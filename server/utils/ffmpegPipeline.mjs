import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateOverlayAss, generateSrtContent } from './assGenerator.mjs';
import { detectRuntimeCapabilities, probeMedia } from './ffprobe.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
export const TEMP_ROOT = path.join(PROJECT_ROOT, '.heshi-temp');
export const DEFAULT_DYNAMIC_BG_PATH =
  'C:\\Users\\尚大剪辑\\.gemini\\config\\skills\\vertical-talking-head-editing\\assets\\backgrounds\\背景素材1.mp4';

async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

export async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

function parseTimeToSec(str) {
  const m = str.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

function runFfmpeg(args, { cwd, totalDuration = 10, onProgress, encoderLabel = 'auto' }) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { cwd, windowsHide: true });
    let stderr = '';

    proc.stderr.on('data', (chunk) => {
      const txt = chunk.toString();
      stderr += txt;
      const curSec = parseTimeToSec(txt);
      if (curSec !== null && totalDuration > 0 && typeof onProgress === 'function') {
        const pct = Math.min(98, Math.max(2, Math.round((curSec / totalDuration) * 100)));
        onProgress(pct, `${encoderLabel} 正在渲染 ${curSec.toFixed(1)}s / ${totalDuration.toFixed(1)}s`);
      }
    });

    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code === 0) {
        resolve({ stderr });
      } else {
        const tail = stderr.split(/\r?\n/).slice(-14).join('\n');
        reject(new Error(`FFmpeg 退出码 ${code}:\n${tail}`));
      }
    });
  });
}

function getEncoderArgs(encoder = 'libx264', crfOrCq = 20) {
  if (encoder === 'h264_nvenc') {
    return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', String(crfOrCq), '-b:v', '0', '-pix_fmt', 'yuv420p'];
  }
  if (encoder === 'h264_videotoolbox') {
    return ['-c:v', 'h264_videotoolbox', '-b:v', '8M', '-pix_fmt', 'yuv420p'];
  }
  if (encoder === 'h264_qsv') {
    return ['-c:v', 'h264_qsv', '-global_quality', String(crfOrCq), '-pix_fmt', 'yuv420p'];
  }
  if (encoder === 'h264_amf') {
    return ['-c:v', 'h264_amf', '-quality', 'quality', '-pix_fmt', 'yuv420p'];
  }
  return ['-c:v', 'libx264', '-preset', 'medium', '-crf', String(crfOrCq), '-pix_fmt', 'yuv420p'];
}

/** 依据当前主机硬件与用户偏好，动态解析实际使用的 H.264 编码器 */
async function resolveEncoder(preferredEncoder = 'auto') {
  const caps = await detectRuntimeCapabilities();
  if (!preferredEncoder || preferredEncoder === 'auto') {
    return caps.preferredEncoder || 'libx264';
  }
  if (caps.encoders.includes(preferredEncoder)) {
    return preferredEncoder;
  }
  return caps.preferredEncoder || 'libx264';
}

/** 构造安全的 FFmpeg atempo 滤镜链（支持 0.5 ~ 2.5 倍速） */
function buildAtempoChain(speed = 1) {
  const s = Math.max(0.5, Math.min(2.5, Number(speed) || 1));
  if (Math.abs(s - 1) < 0.005) return '';
  if (s >= 0.5 && s <= 2.0) return `atempo=${s.toFixed(3)}`;
  const half = Math.sqrt(s).toFixed(3);
  return `atempo=${half},atempo=${half}`;
}

export async function resolveOutputFilePath(outputDir, baseName, ext = '.mp4', overwrite = false) {
  await ensureDir(outputDir);
  const safeBase = baseName.replace(/[<>:"/\\|?*]+/g, '_');
  const candidate = path.join(outputDir, `${safeBase}${ext}`);
  if (overwrite || !(await fileExists(candidate))) {
    return candidate;
  }
  let idx = 2;
  while (idx < 99) {
    const next = path.join(outputDir, `${safeBase}_${idx}${ext}`);
    if (!(await fileExists(next))) return next;
    idx += 1;
  }
  return path.join(outputDir, `${safeBase}_${Date.now()}${ext}`);
}

/**
 * 工作流一：短视频自动化批量粗剪渲染管线
 * 严格执行：先剪完(trim+concat) -> 切口防爆音(12ms afade) -> 后本地人声降噪净化(highpass+afftdn+loudnorm) -> 硬件加速导出 -> ffprobe 校验
 */
export async function runRoughCutPipeline({
  inputPath,
  outputPath,
  keepSegments = [],
  hasAudio = true,
  denoiseStrength = 'medium',
  audioSmooth = true,
  preferredEncoder = 'auto',
  resolutionCap = 'original',
  onProgress,
}) {
  const jobId = `rc_${crypto.randomBytes(4).toString('hex')}`;
  const jobDir = path.join(TEMP_ROOT, jobId);
  await ensureDir(jobDir);
  await ensureDir(path.dirname(outputPath));
  const actualEncoder = await resolveEncoder(preferredEncoder);

  try {
    const meta = await probeMedia(inputPath);
    const segments = keepSegments.length > 0
      ? keepSegments
      : [{ start: 0, end: meta.duration || 10 }];

    const expectedTotal = segments.reduce((acc, s) => acc + Math.max(0.05, s.end - s.start), 0);
    onProgress?.(5, '正在构建粗剪滤镜管线（先剪完→后降噪→再平滑）...');

    const filterLines = [];
    const concatInputs = [];
    const segCount = segments.length;

    segments.forEach((seg, idx) => {
      const s = Math.max(0, Number(seg.start)).toFixed(3);
      const e = Math.max(Number(seg.start) + 0.05, Number(seg.end)).toFixed(3);
      const segDur = Math.max(0.05, Number(e) - Number(s));

      filterLines.push(`[0:v]trim=start=${s}:end=${e},setpts=PTS-STARTPTS[v${idx}]`);

      if (hasAudio) {
        if (audioSmooth && segDur > 0.06) {
          const fadeOutStart = Math.max(0.01, segDur - 0.012).toFixed(3);
          filterLines.push(
            `[0:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.012,afade=t=out:st=${fadeOutStart}:d=0.012[a${idx}]`
          );
        } else {
          filterLines.push(`[0:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS[a${idx}]`);
        }
        concatInputs.push(`[v${idx}][a${idx}]`);
      } else {
        concatInputs.push(`[v${idx}]`);
      }
    });

    if (hasAudio) {
      filterLines.push(`${concatInputs.join('')}concat=n=${segCount}:v=1:a=1[vcat][acat]`);
      let audioFilterChain = 'anull';
      if (denoiseStrength === 'light') {
        audioFilterChain = 'highpass=f=70,afftdn=nf=-20,loudnorm=I=-16:TP=-1.5:LRA=11';
      } else if (denoiseStrength === 'medium') {
        audioFilterChain = 'highpass=f=85,afftdn=nf=-26,agate=threshold=-42dB:ratio=2.5:attack=10:release=120,loudnorm=I=-16:TP=-1.5:LRA=11';
      } else if (denoiseStrength === 'strong') {
        audioFilterChain = 'highpass=f=100,afftdn=nf=-32,agate=threshold=-36dB:ratio=3.5:attack=8:release=150,loudnorm=I=-16:TP=-1.5:LRA=11';
      }
      filterLines.push(`[acat]${audioFilterChain}[aout]`);
    } else {
      filterLines.push(`${concatInputs.join('')}concat=n=${segCount}:v=1:a=0[vcat]`);
    }

    const scaleSuffix = resolutionCap === '1080p' && Math.max(meta.width, meta.height) > 1920
      ? (meta.height >= meta.width ? ',scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2' : ',scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2')
      : '';
    filterLines.push(`[vcat]setsar=1${scaleSuffix},format=yuv420p[vout]`);

    await fs.writeFile(path.join(jobDir, 'filter.txt'), filterLines.join(';\n'), 'utf8');

    const buildArgs = (encoder) => {
      const args = [
        '-y',
        '-hide_banner',
        '-i', inputPath,
        '-/filter_complex', 'filter.txt',
        '-map', '[vout]',
      ];
      if (hasAudio) {
        args.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
      } else {
        args.push('-an');
      }
      args.push(...getEncoderArgs(encoder, 19), '-movflags', '+faststart', outputPath);
      return args;
    };

    try {
      await runFfmpeg(buildArgs(actualEncoder), {
        cwd: jobDir,
        totalDuration: expectedTotal,
        encoderLabel: actualEncoder,
        onProgress,
      });
    } catch (err) {
      if (actualEncoder !== 'libx264') {
        onProgress?.(10, `${actualEncoder} 编码不可用，自动回退 libx264 渲染...`);
        await runFfmpeg(buildArgs('libx264'), {
          cwd: jobDir,
          totalDuration: expectedTotal,
          encoderLabel: 'libx264',
          onProgress,
        });
      } else {
        throw err;
      }
    }

    onProgress?.(99, '正在执行成品落盘 ffprobe 规格校验...');
    const verified = await probeMedia(outputPath);
    return {
      outputPath,
      originalMeta: meta,
      verifiedMeta: verified,
    };
  } finally {
    await fs.rm(jobDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * 工作流二 V2.0：多轨非线性时间轴全链路精剪合成管线
 * 支持：
 * 1) V1 主轨多段切分 / 删段 / 局部变速（0.5x~2.5x） / 静音
 * 2) 9:16 / 16:9 / 3:4 三层夹心重构图 + AutoBroll 呼吸感景别推拉跳切
 * 3) V2 多条 B-roll 独立入出点、画中画/全屏模式、画布拖拽坐标、Ken Burns 平滑推进动效
 * 4) T1 ASS 高定字幕 + 程序化 HUD 包装
 * 5) A1 BGM 偏移 + sidechaincompress 自动闪避混音
 */
export async function runFineCutPipeline({
  inputPath,
  outputPath,
  clipStart = 0,
  clipEnd = null,
  timeline = null, // { videoClips, brollClips, bgmOffsetSec, tracks }
  targetAspect = '9:16',
  bgMode = 'auto-dynamic',
  enableAutoZoom = true,
  zoomStrength = 0.12,
  zoomIntervalSec = 6,
  brollPath = null,
  brollStart = 2,
  brollEnd = 5,
  bgmPath = null,
  bgmVolume = 0.22,
  bgmDucking = true,
  subtitles = [],
  subtitlePresetId = 'black-gold',
  highlightWords = [],
  enableKeywordBoost = true,
  enableLineSplit = true,
  showTitle = false,
  titleText = '',
  showHook = false,
  hookText = '',
  hookDurationSec = 3,
  showIpBadge = false,
  ipBadgeText = '',
  showProgressBar = false,
  progressStyle = 'minimal',
  chapterCount = 4,
  overlayLayout = {},
  preferredEncoder = 'auto',
  exportSrt = true,
  onProgress,
}) {
  const jobId = `fc_${crypto.randomBytes(4).toString('hex')}`;
  const jobDir = path.join(TEMP_ROOT, jobId);
  await ensureDir(jobDir);
  await ensureDir(path.dirname(outputPath));
  const actualEncoder = await resolveEncoder(preferredEncoder);

  try {
    const meta = await probeMedia(inputPath);
    const fps = Math.min(60, Math.max(24, Math.round(meta.fps || 30)));

    // 解析 V1 主视频轨道片段（支持多段切分、删除、变速）
    const activeVideoClips = Array.isArray(timeline?.videoClips) && timeline.videoClips.length > 0
      ? timeline.videoClips
          .filter((c) => !c.deleted && Number(c.sourceEnd) > Number(c.sourceStart) + 0.05)
          .map((c) => ({
            sourceStart: Math.max(0, Number(c.sourceStart)),
            sourceEnd: Math.min(meta.duration || 9999, Number(c.sourceEnd)),
            speed: Math.max(0.5, Math.min(2.5, Number(c.speed) || 1)),
            muted: Boolean(c.muted),
          }))
      : null;

    let totalDuration = 0;
    let clipOffsetShift = 0;
    if (activeVideoClips && activeVideoClips.length > 0) {
      totalDuration = activeVideoClips.reduce(
        (acc, c) => acc + (c.sourceEnd - c.sourceStart) / c.speed,
        0
      );
    } else {
      const startSec = Math.max(0, Number(clipStart) || 0);
      const endSec = clipEnd && Number(clipEnd) > startSec ? Math.min(meta.duration, Number(clipEnd)) : meta.duration;
      totalDuration = Math.max(0.5, Number((endSec - startSec).toFixed(3)));
      clipOffsetShift = startSec;
    }
    totalDuration = Math.max(0.4, Number(totalDuration.toFixed(3)));

    let outW = meta.width || 1080;
    let outH = meta.height || 1920;
    if (targetAspect === '9:16') {
      outW = 1080;
      outH = 1920;
    } else if (targetAspect === '16:9') {
      outW = 1920;
      outH = 1080;
    } else if (targetAspect === '3:4') {
      outW = 1080;
      outH = 1440;
    }
    outW = outW % 2 === 0 ? outW : outW - 1;
    outH = outH % 2 === 0 ? outH : outH - 1;

    onProgress?.(6, '正在编译时间轴字幕与程序化 HUD 图层...');

    const v1MutedByTrack = Boolean(timeline?.tracks?.v1?.muted);
    const t1HiddenByTrack = Boolean(timeline?.tracks?.t1?.hidden);
    const v2HiddenByTrack = Boolean(timeline?.tracks?.v2?.hidden);
    const a1MutedByTrack = Boolean(timeline?.tracks?.a1?.muted);

    const shiftedSubtitles = t1HiddenByTrack
      ? []
      : (subtitles || [])
          .map((s) => ({
            ...s,
            start: Number((Number(s.start) - clipOffsetShift).toFixed(3)),
            end: Number((Number(s.end) - clipOffsetShift).toFixed(3)),
          }))
          .filter((s) => s.end > 0 && s.start < totalDuration)
          .map((s) => ({
            ...s,
            start: Math.max(0, s.start),
            end: Math.min(totalDuration, s.end),
          }));

    const assContent = generateOverlayAss({
      width: outW,
      height: outH,
      totalDuration,
      subtitles: shiftedSubtitles,
      subtitlePresetId,
      highlightWords,
      enableKeywordBoost,
      enableLineSplit,
      showTitle,
      titleText,
      showHook,
      hookText,
      hookDurationSec,
      showIpBadge,
      ipBadgeText,
      showProgressBar,
      progressStyle,
      chapterCount,
      overlayLayout,
    });

    await fs.writeFile(path.join(jobDir, 'overlay.ass'), assContent, 'utf8');

    let srtOutputPath = null;
    if (exportSrt && shiftedSubtitles.length > 0) {
      srtOutputPath = outputPath.replace(/\.[^.]+$/, '.srt');
      await fs.writeFile(srtOutputPath, '\uFEFF' + generateSrtContent(shiftedSubtitles), 'utf8');
    }

    // 整理输入源
    const inputArgs = [];
    let nextInputIdx = 0;

    if (activeVideoClips && activeVideoClips.length > 0) {
      inputArgs.push('-i', inputPath);
    } else {
      inputArgs.push('-ss', clipOffsetShift.toFixed(3), '-t', totalDuration.toFixed(3), '-i', inputPath);
    }
    const mainInputIdx = nextInputIdx++;

    const hasBuiltinDynamicBg = await fileExists(DEFAULT_DYNAMIC_BG_PATH);
    let dynBgIdx = -1;
    if (bgMode === 'auto-dynamic' && hasBuiltinDynamicBg) {
      dynBgIdx = nextInputIdx++;
      inputArgs.push('-stream_loop', '-1', '-t', totalDuration.toFixed(3), '-i', DEFAULT_DYNAMIC_BG_PATH);
    }

    // 收集 V2 多条 B-roll 片段（兼容旧版单条 brollPath）
    const rawBrolls = !v2HiddenByTrack && Array.isArray(timeline?.brollClips) && timeline.brollClips.length > 0
      ? timeline.brollClips
      : (!v2HiddenByTrack && brollPath ? [{
          id: 'broll_legacy',
          path: brollPath,
          start: brollStart,
          end: brollEnd,
          displayMode: 'pip',
          kenBurns: true,
          layout: overlayLayout.brollPip,
        }] : []);

    const validBrolls = [];
    for (const br of rawBrolls) {
      if (!br?.path || !(await fileExists(br.path))) continue;
      const bStart = Math.max(0, Number(br.start) || 0);
      const bEnd = Math.min(totalDuration, Math.max(bStart + 0.3, Number(br.end) || bStart + 2.5));
      if (bEnd <= bStart + 0.2 || bStart >= totalDuration) continue;
      const isImage = /\.(png|jpe?g|webp)$/i.test(br.path);
      const idx = nextInputIdx++;
      if (isImage) {
        inputArgs.push('-loop', '1', '-t', totalDuration.toFixed(3), '-i', br.path);
      } else {
        inputArgs.push('-stream_loop', '-1', '-t', totalDuration.toFixed(3), '-i', br.path);
      }
      validBrolls.push({
        ...br,
        inputIdx: idx,
        isImage,
        start: bStart,
        end: bEnd,
      });
    }

    let bgmIdx = -1;
    if (!a1MutedByTrack && bgmPath && (await fileExists(bgmPath))) {
      bgmIdx = nextInputIdx++;
      inputArgs.push('-stream_loop', '-1', '-t', totalDuration.toFixed(3), '-i', bgmPath);
    }

    const filterLines = [];
    const hasVoiceAudio = meta.hasAudio && !v1MutedByTrack;

    // 1) 编译 V1 主轨（多段切割 + 变速 + 音画拼接）
    if (activeVideoClips && activeVideoClips.length > 0) {
      const concatPairs = [];
      activeVideoClips.forEach((c, idx) => {
        const s = c.sourceStart.toFixed(3);
        const e = c.sourceEnd.toFixed(3);
        const ptsExpr = Math.abs(c.speed - 1) < 0.005 ? 'PTS-STARTPTS' : `(PTS-STARTPTS)/${c.speed.toFixed(3)}`;
        filterLines.push(`[${mainInputIdx}:v]trim=start=${s}:end=${e},setpts=${ptsExpr}[vseg${idx}]`);

        if (hasVoiceAudio) {
          const atempo = c.muted ? 'volume=0' : buildAtempoChain(c.speed);
          const atempoPart = atempo ? `,${atempo}` : '';
          const outDur = Math.max(0.05, (c.sourceEnd - c.sourceStart) / c.speed);
          const fadeOutSt = Math.max(0.01, outDur - 0.012).toFixed(3);
          filterLines.push(
            `[${mainInputIdx}:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS${atempoPart},afade=t=in:st=0:d=0.012,afade=t=out:st=${fadeOutSt}:d=0.012[aseg${idx}]`
          );
          concatPairs.push(`[vseg${idx}][aseg${idx}]`);
        } else {
          concatPairs.push(`[vseg${idx}]`);
        }
      });

      if (hasVoiceAudio) {
        filterLines.push(`${concatPairs.join('')}concat=n=${activeVideoClips.length}:v=1:a=1[v_src][a_src]`);
      } else {
        filterLines.push(`${concatPairs.join('')}concat=n=${activeVideoClips.length}:v=1:a=0[v_src]`);
      }
    } else {
      filterLines.push(`[${mainInputIdx}:v]null[v_src]`);
      if (hasVoiceAudio) {
        filterLines.push(`[${mainInputIdx}:a]anull[a_src]`);
      }
    }

    // 2) 主画面重构图 + AutoBroll 呼吸推拉跳切
    const needReframe = targetAspect !== 'original' &&
      (Math.abs((meta.width / Math.max(1, meta.height)) - (outW / outH)) > 0.05 || meta.width !== outW || meta.height !== outH);

    if (enableAutoZoom && zoomStrength > 0.01) {
      const zScale = (1 + Math.min(0.25, Math.max(0.05, zoomStrength))).toFixed(3);
      const period = Math.max(4, Number(zoomIntervalSec) || 6);
      const halfPeriod = (period / 2).toFixed(2);
      filterLines.push(`[v_src]fps=${fps},setsar=1[v_fps]`);
      if (needReframe) {
        filterLines.push(`[v_fps]scale=${outW}:${outH}:force_original_aspect_ratio=decrease[v_fit]`);
      } else {
        filterLines.push(`[v_fps]scale=${outW}:${outH}[v_fit]`);
      }
      filterLines.push(`[v_fit]split=2[v_norm][v_forzoom]`);
      filterLines.push(
        `[v_forzoom]scale=w='trunc(iw*${zScale}/2)*2':h='trunc(ih*${zScale}/2)*2',crop=w=iw/${zScale}:h=ih/${zScale}:x='(iw-ow)/2':y='(ih-oh)/3'[v_zoomed]`
      );
      filterLines.push(
        `[v_norm][v_zoomed]overlay=x=0:y=0:enable='gte(mod(t,${period}),${halfPeriod})'[fg_base]`
      );
    } else {
      if (needReframe) {
        filterLines.push(`[v_src]fps=${fps},setsar=1,scale=${outW}:${outH}:force_original_aspect_ratio=decrease[fg_base]`);
      } else {
        filterLines.push(`[v_src]fps=${fps},setsar=1,scale=${outW}:${outH}[fg_base]`);
      }
    }

    // 3) 三层夹心底图合成
    if (needReframe) {
      if (dynBgIdx >= 0) {
        filterLines.push(
          `[${dynBgIdx}:v]fps=${fps},scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},eq=brightness=-0.12[bg_base]`
        );
      } else if (bgMode === 'solid') {
        filterLines.push(`color=c=#09090B:s=${outW}x${outH}:r=${fps}:d=${totalDuration}[bg_base]`);
      } else {
        filterLines.push(`[v_fit_bg_src]null[bg_tmp]` && '');
        // 从 fg_base 衍生模糊背景避免占用已消耗流
        filterLines.push(`[fg_base]split=2[fg_main][fg_for_bg]`);
        filterLines.push(
          `[fg_for_bg]scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},gblur=sigma=28,eq=brightness=-0.22[bg_base]`
        );
        filterLines.push(`[bg_base][fg_main]overlay=x=(W-w)/2:y=(H-h)/2[canvas_0]`);
      }
      if (dynBgIdx >= 0 || bgMode === 'solid') {
        filterLines.push(`[bg_base][fg_base]overlay=x=(W-w)/2:y=(H-h)/2[canvas_0]`);
      }
    } else {
      filterLines.push(`[fg_base]null[canvas_0]`);
    }

    let currentVideoLabel = 'canvas_0';

    // 4) V2 多条 B-roll 独立叠加（支持画中画/全屏 + 各自画布位置大小 + Ken Burns 缓慢微推进动效）
    validBrolls.forEach((br, idx) => {
      const isFullscreen = br.displayMode === 'fullscreen';
      const pip = br.layout || overlayLayout.brollPip || { xPct: 73, yPct: 27, widthPct: 38, heightPct: 22 };

      const targetW = isFullscreen ? outW : Math.max(120, Math.round(((pip.widthPct || 38) / 100) * outW / 2) * 2);
      const targetH = isFullscreen ? outH : Math.max(120, Math.round(((pip.heightPct || 22) / 100) * outH / 2) * 2);
      const posX = isFullscreen ? 0 : Math.max(0, Math.min(outW - targetW, Math.round((pip.xPct / 100) * outW - targetW / 2)));
      const posY = isFullscreen ? 0 : Math.max(0, Math.min(outH - targetH, Math.round((pip.yPct / 100) * outH - targetH / 2)));

      const bStart = br.start.toFixed(2);
      const bEnd = br.end.toFixed(2);
      const bDur = Math.max(0.3, br.end - br.start).toFixed(2);
      const brLabel = `broll_${idx}`;
      const nextLabel = `canvas_br_${idx}`;

      if (br.isImage && br.kenBurns !== false) {
        // Ken Burns 微推缓慢移动（对放大 1.08x 的静态图执行平滑位置裁剪，无抖动、高速渲染）
        const upW = Math.round((targetW * 1.08) / 2) * 2;
        const upH = Math.round((targetH * 1.08) / 2) * 2;
        filterLines.push(
          `[${br.inputIdx}:v]fps=${fps},scale=${upW}:${upH}:force_original_aspect_ratio=increase,crop=${upW}:${upH},crop=w=${targetW}:h=${targetH}:x='(iw-ow)/2':y='(ih-oh)*0.65 - (ih-oh)*0.45*min(1,max(0,(t-${bStart})/${bDur}))'[${brLabel}]`
        );
      } else {
        filterLines.push(
          `[${br.inputIdx}:v]fps=${fps},scale=${targetW}:${targetH}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH}[${brLabel}]`
        );
      }

      filterLines.push(
        `[${currentVideoLabel}][${brLabel}]overlay=x=${posX}:y=${posY}:enable='between(t,${bStart},${bEnd})'[${nextLabel}]`
      );
      currentVideoLabel = nextLabel;
    });

    // 5) 烧录 T1 ASS 字幕 + 程序化 HUD
    filterLines.push(`[${currentVideoLabel}]ass='overlay.ass',format=yuv420p[vout]`);

    // 6) A1 BGM 轨 + 人声闪避混音
    const bgmOffsetMs = Math.max(0, Math.round((Number(timeline?.bgmOffsetSec) || 0) * 1000));
    if (hasVoiceAudio && bgmIdx >= 0) {
      filterLines.push(`[a_src]highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11[voice_clean]`);
      const delayPart = bgmOffsetMs > 0 ? `,adelay=${bgmOffsetMs}|${bgmOffsetMs}` : '';
      filterLines.push(`[${bgmIdx}:a]volume=${Math.max(0.05, Math.min(1, Number(bgmVolume) || 0.22)).toFixed(2)}${delayPart}[bgm_vol]`);
      if (bgmDucking) {
        filterLines.push(`[voice_clean]asplit=2[v_sc][v_mix]`);
        filterLines.push(`[bgm_vol][v_sc]sidechaincompress=threshold=0.03:ratio=7:attack=25:release=320[bgm_ducked]`);
        filterLines.push(`[v_mix][bgm_ducked]amix=inputs=2:duration=first:normalize=0[aout]`);
      } else {
        filterLines.push(`[voice_clean][bgm_vol]amix=inputs=2:duration=first:normalize=0[aout]`);
      }
    } else if (hasVoiceAudio) {
      filterLines.push(`[a_src]highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`);
    } else if (bgmIdx >= 0) {
      filterLines.push(`[${bgmIdx}:a]volume=${Math.max(0.05, Math.min(1, Number(bgmVolume) || 0.3)).toFixed(2)}[aout]`);
    }

    const cleanFilters = filterLines.filter(Boolean);
    await fs.writeFile(path.join(jobDir, 'filter.txt'), cleanFilters.join(';\n'), 'utf8');

    const buildArgs = (encoder) => {
      const args = [
        '-y',
        '-hide_banner',
        ...inputArgs,
        '-/filter_complex', 'filter.txt',
        '-map', '[vout]',
      ];
      if (hasVoiceAudio || bgmIdx >= 0) {
        args.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
      } else {
        args.push('-an');
      }
      args.push(...getEncoderArgs(encoder, 19), '-movflags', '+faststart', outputPath);
      return args;
    };

    onProgress?.(12, `正在调用 ${actualEncoder} 进行多轨精剪合成...`);
    try {
      await runFfmpeg(buildArgs(actualEncoder), {
        cwd: jobDir,
        totalDuration,
        encoderLabel: actualEncoder,
        onProgress,
      });
    } catch (err) {
      if (actualEncoder !== 'libx264') {
        onProgress?.(14, `${actualEncoder} 不可用，切换 libx264 渲染...`);
        await runFfmpeg(buildArgs('libx264'), {
          cwd: jobDir,
          totalDuration,
          encoderLabel: 'libx264',
          onProgress,
        });
      } else {
        throw err;
      }
    }

    onProgress?.(99, '正在核验多轨精剪成品规格...');
    const verified = await probeMedia(outputPath);
    return {
      outputPath,
      srtOutputPath,
      verifiedMeta: verified,
    };
  } finally {
    await fs.rm(jobDir, { recursive: true, force: true }).catch(() => {});
  }
}
