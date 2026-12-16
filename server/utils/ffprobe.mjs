import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.m4v', '.avi', '.webm']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.aac', '.m4a', '.flac', '.ogg']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

/** 判断是否为系统隐藏文件或 macOS 资源分叉文件 */
export function isIgnoredSystemFile(filename) {
  const base = path.basename(filename);
  if (base.startsWith('._')) return true;
  if (base === '.DS_Store' || base === 'Thumbs.db' || base === 'desktop.ini') return true;
  if (base.startsWith('.heshi-')) return true;
  return false;
}

function parseFrameRate(raw) {
  if (!raw || typeof raw !== 'string') return 30;
  if (raw.includes('/')) {
    const [n, d] = raw.split('/').map(Number);
    if (d && !Number.isNaN(n) && !Number.isNaN(d)) {
      return Number((n / d).toFixed(2));
    }
  }
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? Number(num.toFixed(2)) : 30;
}

/** 单文件只读探测（ffprobe） */
export async function probeMedia(filePath) {
  const absPath = path.resolve(filePath);
  const stat = await fs.stat(absPath);

  const { stdout } = await execFileAsync(
    'ffprobe',
    [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      absPath,
    ],
    { maxBuffer: 10 * 1024 * 1024 }
  );

  const data = JSON.parse(stdout || '{}');
  const streams = Array.isArray(data.streams) ? data.streams : [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');
  const duration = Number(data.format?.duration || videoStream?.duration || audioStream?.duration || 0);

  let width = Number(videoStream?.width || 0);
  let height = Number(videoStream?.height || 0);

  // 处理手机竖拍 rotation 旋转元数据
  const sideData = Array.isArray(videoStream?.side_data_list) ? videoStream.side_data_list : [];
  const rotData = sideData.find((d) => typeof d.rotation === 'number');
  const tagRotate = Number(videoStream?.tags?.rotate || 0);
  const rotation = Math.abs(rotData?.rotation || tagRotate || 0);
  if (rotation === 90 || rotation === 270) {
    [width, height] = [height, width];
  }

  const fps = parseFrameRate(videoStream?.r_frame_rate || videoStream?.avg_frame_rate);
  const colorTransfer = videoStream?.color_transfer || '';
  const colorSpace = videoStream?.color_space || '';
  const isHdr = /smpte2084|arib-std-b67|bt2020/i.test(`${colorTransfer} ${colorSpace}`);

  return {
    id: Buffer.from(absPath).toString('base64url'),
    path: absPath,
    name: path.basename(absPath),
    ext: path.extname(absPath).toLowerCase(),
    dir: path.dirname(absPath),
    sizeBytes: stat.size,
    duration: Number(duration.toFixed(3)),
    width,
    height,
    fps,
    videoCodec: videoStream?.codec_name || 'unknown',
    audioCodec: audioStream?.codec_name || null,
    hasAudio: Boolean(audioStream),
    colorSpace: isHdr ? 'HDR' : 'SDR',
    aspectLabel: width && height ? (height > width ? '竖屏' : width === height ? '方形' : '横屏') : '音频',
  };
}

/** 扫描文件或整文件夹，自动过滤 macOS ._* 及隐藏垃圾文件 */
export async function scanMediaPath(targetPath) {
  const absTarget = path.resolve(targetPath);
  const stat = await fs.stat(absTarget);

  const candidatePaths = [];
  const skippedHidden = [];

  if (stat.isFile()) {
    if (isIgnoredSystemFile(absTarget)) {
      skippedHidden.push(path.basename(absTarget));
    } else if (VIDEO_EXTS.has(path.extname(absTarget).toLowerCase())) {
      candidatePaths.push(absTarget);
    }
  } else if (stat.isDirectory()) {
    const entries = await fs.readdir(absTarget, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (isIgnoredSystemFile(entry.name)) {
        skippedHidden.push(entry.name);
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (VIDEO_EXTS.has(ext)) {
        candidatePaths.push(path.join(absTarget, entry.name));
      }
    }
    candidatePaths.sort((a, b) => path.basename(a).localeCompare(path.basename(b), 'zh-CN'));
  }

  // 控制并发为 3，防止大量视频探测挤占资源
  const items = [];
  const errors = [];
  const concurrency = 3;
  for (let i = 0; i < candidatePaths.length; i += concurrency) {
    const chunk = candidatePaths.slice(i, i + concurrency);
    const results = await Promise.allSettled(chunk.map((p) => probeMedia(p)));
    results.forEach((res, idx) => {
      if (res.status === 'fulfilled') {
        items.push(res.value);
      } else {
        errors.push({ path: chunk[idx], error: res.reason?.message || '探测失败' });
      }
    });
  }

  return {
    rootDir: stat.isDirectory() ? absTarget : path.dirname(absTarget),
    items,
    skippedHidden,
    errors,
  };
}

let cachedCapabilities = null;

/** 跨平台探测当前主机真实显卡列表（内存缓存，避免重复拉起系统查询） */
export async function detectGpuInfo() {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await execFileAsync(
        'powershell',
        ['-NoProfile', '-Command', '(Get-CimInstance Win32_VideoController).Name'],
        { timeout: 3500 }
      );
      return stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => s && !/microsoft basic|virtual|remote/i.test(s));
    }
    if (process.platform === 'darwin') {
      const { stdout } = await execFileAsync('system_profiler', ['SPDisplaysDataType'], { timeout: 3500 });
      const matches = Array.from(stdout.matchAll(/Chipset Model:\s*(.+)/g)).map((m) => m[1].trim());
      return matches.filter(Boolean);
    }
    const { stdout } = await execFileAsync('sh', ['-c', 'lspci | grep -iE "vga|3d|display"'], { timeout: 3000 });
    return stdout
      .split(/\r?\n/)
      .map((s) => s.replace(/^.*:\s*/, '').trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** 探测 FFmpeg 版本、本机显卡与自适应推荐编码器 */
export async function detectRuntimeCapabilities(forceRefresh = false) {
  if (cachedCapabilities && !forceRefresh) {
    return cachedCapabilities;
  }

  let ffmpegVersion = '未知';
  let encoders = ['libx264'];
  const [gpuNames] = await Promise.all([detectGpuInfo()]);

  try {
    const { stdout: vOut } = await execFileAsync('ffmpeg', ['-version']);
    const firstLine = (vOut || '').split('\n')[0] || '';
    ffmpegVersion = firstLine.replace(/^ffmpeg version\s+/i, '').split(' ')[0] || '已安装';
  } catch {
    ffmpegVersion = '未检测到';
  }

  try {
    const { stdout: eOut } = await execFileAsync('ffmpeg', ['-hide_banner', '-encoders']);
    const found = [];
    if (/\bh264_nvenc\b/.test(eOut)) found.push('h264_nvenc');
    if (/\bh264_videotoolbox\b/.test(eOut)) found.push('h264_videotoolbox');
    if (/\bh264_amf\b/.test(eOut)) found.push('h264_amf');
    if (/\bh264_qsv\b/.test(eOut)) found.push('h264_qsv');
    if (/\blibx264\b/.test(eOut)) found.push('libx264');
    if (found.length > 0) encoders = found;
  } catch {
    // 保留默认回退
  }

  const gpuJoined = gpuNames.join(' | ');
  const hasNvidia = /nvidia|geforce|rtx|gtx|quadro|tesla/i.test(gpuJoined);
  const hasAmd = /amd|radeon/i.test(gpuJoined);
  const hasIntel = /intel|arc|uhd|iris/i.test(gpuJoined);

  // 根据当前主机实际显卡配置智能选择最优编码器
  let preferredEncoder = 'libx264';
  if (hasNvidia && encoders.includes('h264_nvenc')) {
    preferredEncoder = 'h264_nvenc';
  } else if (process.platform === 'darwin' && encoders.includes('h264_videotoolbox')) {
    preferredEncoder = 'h264_videotoolbox';
  } else if (hasAmd && encoders.includes('h264_amf')) {
    preferredEncoder = 'h264_amf';
  } else if (hasIntel && encoders.includes('h264_qsv')) {
    preferredEncoder = 'h264_qsv';
  } else if (encoders.includes('h264_nvenc')) {
    preferredEncoder = 'h264_nvenc';
  } else if (encoders.includes('h264_amf')) {
    preferredEncoder = 'h264_amf';
  } else if (encoders.includes('h264_qsv')) {
    preferredEncoder = 'h264_qsv';
  }

  const primaryGpu = gpuNames[0] || (process.platform === 'darwin' ? 'Apple Silicon / GPU' : '通用 CPU 渲染');
  const encoderLabelMap = {
    h264_nvenc: 'NVIDIA NVENC',
    h264_videotoolbox: 'Apple VideoToolbox',
    h264_amf: 'AMD AMF',
    h264_qsv: 'Intel QSV',
    libx264: 'CPU libx264',
  };
  const encoderSummary = `${encoderLabelMap[preferredEncoder] || preferredEncoder}${gpuNames[0] ? ` · ${gpuNames[0]}` : ''}`;

  cachedCapabilities = {
    ffmpegVersion,
    gpuNames,
    primaryGpu,
    encoders,
    preferredEncoder,
    encoderSummary,
  };
  return cachedCapabilities;
}

export function isSupportedAssetExt(filename, kind = 'any') {
  const ext = path.extname(filename).toLowerCase();
  if (kind === 'video') return VIDEO_EXTS.has(ext);
  if (kind === 'audio') return AUDIO_EXTS.has(ext);
  if (kind === 'image') return IMAGE_EXTS.has(ext);
  return VIDEO_EXTS.has(ext) || AUDIO_EXTS.has(ext) || IMAGE_EXTS.has(ext);
}
