import { spawn } from 'node:child_process';

/**
 * 调用 FFmpeg silencedetect 探测静音气口区间
 * @param {string} filePath
 * @param {{ noiseDb?: number, minSilenceSec?: number, duration?: number }} opts
 */
export async function detectSilenceIntervals(filePath, opts = {}) {
  const noiseDb = Number.isFinite(opts.noiseDb) ? opts.noiseDb : -32;
  const minSilenceSec = Number.isFinite(opts.minSilenceSec) ? opts.minSilenceSec : 0.35;
  const duration = Number(opts.duration || 0);

  return new Promise((resolve, reject) => {
    const args = [
      '-hide_banner',
      '-i', filePath,
      '-af', `silencedetect=noise=${noiseDb}dB:d=${minSilenceSec}`,
      '-f', 'null',
      '-',
    ];

    const proc = spawn('ffmpeg', args, { windowsHide: true });
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      // 无音频流时可能返回非 0，兜底返回空静音表避免整条流程崩溃
      if (code !== 0 && !stderr.includes('silence_start') && /does not contain any stream|matches no streams/i.test(stderr)) {
        return resolve([]);
      }
      const silences = [];
      let currentStart = null;
      const lines = stderr.split(/\r?\n/);
      for (const line of lines) {
        const startMatch = line.match(/silence_start:\s*([0-9.]+)/);
        if (startMatch) {
          currentStart = Number(startMatch[1]);
          continue;
        }
        const endMatch = line.match(/silence_end:\s*([0-9.]+)/);
        if (endMatch && currentStart !== null) {
          const end = Number(endMatch[1]);
          if (end > currentStart) {
            silences.push({
              start: Number(currentStart.toFixed(3)),
              end: Number(end.toFixed(3)),
            });
          }
          currentStart = null;
        }
      }
      if (currentStart !== null && duration > currentStart) {
        silences.push({
          start: Number(currentStart.toFixed(3)),
          end: Number(duration.toFixed(3)),
        });
      }
      resolve(silences);
    });
  });
}

/**
 * 合并有重叠或紧邻的时间区间
 */
function mergeRanges(ranges, gapTolerance = 0.04) {
  if (!ranges.length) return [];
  const sorted = [...ranges]
    .map((r) => ({ start: Math.max(0, r.start), end: Math.max(0, r.end), label: r.label }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);

  const merged = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr.start <= prev.end + gapTolerance) {
      prev.end = Math.max(prev.end, curr.end);
      if (curr.label && prev.label !== curr.label) {
        prev.label = prev.label || curr.label;
      }
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

/**
 * 根据静音区间 + 人工/AI删除的 NG 废条区间，计算最终保留的片段列表
 * - 大于 keepGapSec（默认 0.25s）的停顿压缩为保留前后半段各一半呼吸间隔（总计 keepGapSec）
 * - 首尾静音自动裁除（trimEdges = true）
 */
export function buildKeepSegments(duration, silences = [], opts = {}) {
  const keepGapSec = Number.isFinite(opts.keepGapSec) ? Math.max(0, opts.keepGapSec) : 0.25;
  const trimEdges = opts.trimEdges !== false;
  const excludedRanges = Array.isArray(opts.excludedRanges) ? opts.excludedRanges : [];

  const removeList = [];

  for (const s of silences) {
    const len = s.end - s.start;
    if (len <= 0.05) continue;
    const isLeading = s.start <= 0.08;
    const isTrailing = duration > 0 && s.end >= duration - 0.08;

    if (trimEdges && (isLeading || isTrailing)) {
      removeList.push({ start: s.start, end: s.end, reason: 'edge_silence' });
      continue;
    }

    if (len > keepGapSec + 0.06) {
      const halfKeep = keepGapSec / 2;
      const cutStart = Number((s.start + halfKeep).toFixed(3));
      const cutEnd = Number((s.end - halfKeep).toFixed(3));
      if (cutEnd > cutStart + 0.04) {
        removeList.push({ start: cutStart, end: cutEnd, reason: 'breath_silence' });
      }
    }
  }

  for (const ex of excludedRanges) {
    if (Number.isFinite(ex.start) && Number.isFinite(ex.end) && ex.end > ex.start) {
      removeList.push({
        start: Math.max(0, Number(ex.start)),
        end: Math.min(duration, Number(ex.end)),
        reason: ex.reason || 'ng_cut',
      });
    }
  }

  const mergedRemovals = mergeRanges(removeList, 0.05);

  const keeps = [];
  let cursor = 0;
  for (const rem of mergedRemovals) {
    if (rem.start > cursor + 0.08) {
      keeps.push({
        start: Number(cursor.toFixed(3)),
        end: Number(rem.start.toFixed(3)),
      });
    }
    cursor = Math.max(cursor, rem.end);
  }
  if (duration - cursor > 0.08) {
    keeps.push({
      start: Number(cursor.toFixed(3)),
      end: Number(duration.toFixed(3)),
    });
  }

  // 若整段都被误判删光，至少保底保留原片避免空渲染
  const finalKeeps = keeps.length > 0 ? keeps : [{ start: 0, end: Number(duration.toFixed(3)) }];
  const estimatedDuration = Number(
    finalKeeps.reduce((acc, seg) => acc + (seg.end - seg.start), 0).toFixed(3)
  );

  return {
    keepSegments: finalKeeps,
    removedSegments: mergedRemovals,
    originalDuration: Number(duration.toFixed(3)),
    estimatedDuration,
    savedDuration: Number(Math.max(0, duration - estimatedDuration).toFixed(3)),
  };
}
