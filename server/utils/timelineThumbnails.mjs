import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { TEMP_ROOT, fileExists } from './ffmpegPipeline.mjs';
import { probeMedia } from './ffprobe.mjs';

const THUMB_CACHE_ROOT = path.join(TEMP_ROOT, 'thumbs');

function runProcessBuffer(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { windowsHide: true });
    const chunks = [];
    let stderr = '';
    proc.stdout.on('data', (d) => chunks.push(d));
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(stderr.slice(-300) || `ffmpeg exit ${code}`));
    });
  });
}

/**
 * 提取视频时间轴资产：
 * 1. 抽取 12~18 张连续关键帧 JPEG 缩略图供 V1 轨道展示
 * 2. 提取音频 2kHz 单声道 PCM 归一化为 140 个波形振幅点
 */
export async function extractTimelineAssets(filePath, mediaIdHint = '') {
  const absPath = path.resolve(filePath);
  const meta = await probeMedia(absPath);
  const hashKey = mediaIdHint || crypto.createHash('md5').update(`${absPath}_${meta.sizeBytes}`).digest('hex').slice(0, 12);
  const thumbDir = path.join(THUMB_CACHE_ROOT, hashKey);
  await fs.mkdir(thumbDir, { recursive: true });

  const metaJsonPath = path.join(thumbDir, 'timeline.json');
  if (await fileExists(metaJsonPath)) {
    try {
      const cached = JSON.parse(await fs.readFile(metaJsonPath, 'utf8'));
      if (Array.isArray(cached.thumbnails) && cached.thumbnails.length > 0 && Array.isArray(cached.waveform)) {
        return cached;
      }
    } catch {
      // 缓存损坏时重新生成
    }
  }

  const duration = Math.max(0.5, Number(meta.duration || 10));
  const targetCount = Math.min(18, Math.max(8, Math.ceil(duration / 2)));
  const fpsVal = (targetCount / duration).toFixed(4);
  const thumbPattern = path.join(thumbDir, 'thumb_%02d.jpg');

  // 1. 快速抽帧缩略图
  await runProcessBuffer([
    '-y',
    '-hide_banner',
    '-loglevel', 'error',
    '-i', absPath,
    '-vf', `fps=${fpsVal},scale=144:-2`,
    '-q:v', '5',
    '-frames:v', String(targetCount),
    thumbPattern,
  ]);

  const files = (await fs.readdir(thumbDir))
    .filter((f) => /^thumb_\d+\.jpg$/i.test(f))
    .sort()
    .map((f) => path.join(thumbDir, f));

  // 2. 提取 PCM 音频波形（140 个分桶振幅）
  const bucketCount = 140;
  let waveform = Array.from({ length: bucketCount }, () => 0.2);

  if (meta.hasAudio) {
    try {
      const pcmBuf = await runProcessBuffer([
        '-hide_banner',
        '-loglevel', 'error',
        '-i', absPath,
        '-vn',
        '-ac', '1',
        '-ar', '2000',
        '-f', 's16le',
        'pipe:1',
      ]);

      const sampleCount = Math.floor(pcmBuf.length / 2);
      if (sampleCount > 0) {
        const samplesPerBucket = Math.max(1, Math.floor(sampleCount / bucketCount));
        const rawPeaks = [];
        let maxPeak = 1;
        for (let b = 0; b < bucketCount; b++) {
          const startIdx = b * samplesPerBucket;
          const endIdx = Math.min(sampleCount, startIdx + samplesPerBucket);
          let sumAbs = 0;
          let count = 0;
          for (let i = startIdx; i < endIdx; i++) {
            const val = Math.abs(pcmBuf.readInt16LE(i * 2));
            sumAbs += val;
            count++;
          }
          const avg = count > 0 ? sumAbs / count : 0;
          if (avg > maxPeak) maxPeak = avg;
          rawPeaks.push(avg);
        }
        waveform = rawPeaks.map((v) =>
          Number(Math.min(1, Math.max(0.06, (v / maxPeak) * 0.96 + 0.04)).toFixed(3))
        );
      }
    } catch {
      // 音轨波形失败时保留兜底波形
    }
  }

  const payload = {
    duration: meta.duration,
    thumbnails: files,
    waveform,
  };
  await fs.writeFile(metaJsonPath, JSON.stringify(payload), 'utf8').catch(() => {});
  return payload;
}
