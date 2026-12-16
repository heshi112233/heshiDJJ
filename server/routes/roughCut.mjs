import path from 'node:path';
import express from 'express';
import { detectNgSegments, transcribeWithWhisper } from '../utils/aiClient.mjs';
import { parseSrtContent } from '../utils/assGenerator.mjs';
import { resolveOutputFilePath, runRoughCutPipeline } from '../utils/ffmpegPipeline.mjs';
import { probeMedia } from '../utils/ffprobe.mjs';
import { jobManager } from '../utils/jobManager.mjs';
import { buildKeepSegments, detectSilenceIntervals } from '../utils/silence.mjs';

export function createRoughCutRouter() {
  const router = express.Router();

  /** Step 1 & 3：分析单条视频的静音气口并计算保留区间 */
  router.post('/analyze', async (req, res) => {
    try {
      const {
        filePath,
        noiseDb = -32,
        minSilenceSec = 0.35,
        keepGapSec = 0.25,
        trimEdges = true,
        excludedRanges = [],
      } = req.body || {};

      if (!filePath) return res.status(400).json({ error: '缺少 filePath 参数' });

      const meta = await probeMedia(filePath);
      const silences = meta.hasAudio
        ? await detectSilenceIntervals(filePath, { noiseDb, minSilenceSec, duration: meta.duration })
        : [];

      const plan = buildKeepSegments(meta.duration, silences, {
        keepGapSec,
        trimEdges,
        excludedRanges,
      });

      res.json({
        meta,
        silences,
        ...plan,
      });
    } catch (err) {
      res.status(500).json({ error: err?.message || '气口分析失败' });
    }
  });

  /** 转录获取带时间戳逐字稿，或解析用户导入的 SRT 文本 */
  router.post('/transcribe', async (req, res) => {
    try {
      const { filePath, srtText, aiConfig } = req.body || {};
      if (srtText && String(srtText).trim()) {
        const segments = parseSrtContent(srtText);
        return res.json({ segments, source: 'srt' });
      }
      if (!filePath) return res.status(400).json({ error: '缺少 filePath 或 srtText' });
      const segments = await transcribeWithWhisper(filePath, aiConfig);
      res.json({ segments, source: 'whisper' });
    } catch (err) {
      res.status(400).json({ error: err?.message || '转录失败' });
    }
  });

  /** 逐条串行口误/NG 废条标红（支持 AI 与离线规则兜底） */
  router.post('/detect-ng', async (req, res) => {
    try {
      const { segments = [], aiConfig = {} } = req.body || {};
      const result = await detectNgSegments(segments, aiConfig);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err?.message || 'NG 检测失败' });
    }
  });

  /**
   * Step 5 & 6：执行首条试导验收 或 分批并发导出（每批 2 条）
   * 通过 SSE /api/jobs/:id/events 推送实时进度与最终校验对照表
   */
  router.post('/export', async (req, res) => {
    const {
      tasks = [], // [{ id, filePath, displayName, keepSegments, hasAudio, originalDuration }]
      outputDir = '',
      denoiseStrength = 'medium',
      audioSmooth = true,
      preferredEncoder = 'h264_nvenc',
      resolutionCap = 'original',
      batchSize = 2,
      overwrite = false,
    } = req.body || {};

    if (!Array.isArray(tasks) || tasks.length === 0) {
      return res.status(400).json({ error: '没有可导出的粗剪任务' });
    }

    const job = jobManager.createJob('rough-cut-export', { totalCount: tasks.length });
    res.json({ jobId: job.id });

    // 后台异步执行分批导出，避免阻塞 HTTP 请求
    (async () => {
      const results = [];
      const failures = [];
      const safeBatchSize = Math.max(1, Math.min(3, Number(batchSize) || 2));

      try {
        for (let i = 0; i < tasks.length; i += safeBatchSize) {
          const batch = tasks.slice(i, i + safeBatchSize);
          const batchNum = Math.floor(i / safeBatchSize) + 1;
          const totalBatches = Math.ceil(tasks.length / safeBatchSize);

          jobManager.updateJob(job.id, {
            message: `正在执行第 ${batchNum}/${totalBatches} 批导出（本批 ${batch.length} 条）...`,
          });

          const settled = await Promise.allSettled(
            batch.map(async (task, idxInBatch) => {
              const globalIdx = i + idxInBatch;
              const targetBaseDir = outputDir && outputDir.trim()
                ? path.resolve(outputDir.trim())
                : path.join(path.dirname(task.filePath), 'AI 粗剪');

              const rawName = task.displayName || path.basename(task.filePath);
              const baseNoExt = path.basename(rawName, path.extname(rawName));
              const outFile = await resolveOutputFilePath(targetBaseDir, baseNoExt, '.mp4', overwrite);

              const resData = await runRoughCutPipeline({
                inputPath: task.filePath,
                outputPath: outFile,
                keepSegments: task.keepSegments || [],
                hasAudio: task.hasAudio !== false,
                denoiseStrength,
                audioSmooth,
                preferredEncoder,
                resolutionCap,
                onProgress: (pct, msg) => {
                  const overallPct = Math.min(
                    99,
                    Math.round(((globalIdx + pct / 100) / tasks.length) * 100)
                  );
                  jobManager.updateJob(job.id, {
                    progress: overallPct,
                    message: `[${globalIdx + 1}/${tasks.length}] ${rawName}: ${msg}`,
                  });
                },
              });

              if (!resData.verifiedMeta || resData.verifiedMeta.sizeBytes <= 0) {
                throw new Error(`${rawName} 导出文件为空或校验失败`);
              }

              return {
                id: task.id,
                fileName: rawName,
                outputPath: resData.outputPath,
                originalDuration: resData.originalMeta.duration,
                outputDuration: resData.verifiedMeta.duration,
                savedDuration: Number(
                  Math.max(0, resData.originalMeta.duration - resData.verifiedMeta.duration).toFixed(2)
                ),
                sizeBytes: resData.verifiedMeta.sizeBytes,
                width: resData.verifiedMeta.width,
                height: resData.verifiedMeta.height,
                fps: resData.verifiedMeta.fps,
                denoiseStrength,
                audioSmooth,
              };
            })
          );

          settled.forEach((item, idx) => {
            if (item.status === 'fulfilled') {
              results.push(item.value);
            } else {
              failures.push({
                id: batch[idx].id,
                fileName: batch[idx].displayName || path.basename(batch[idx].filePath),
                error: item.reason?.message || '导出失败',
              });
            }
          });
        }

        jobManager.updateJob(job.id, {
          status: failures.length === tasks.length ? 'error' : 'done',
          progress: 100,
          message:
            failures.length === 0
              ? `全部 ${results.length} 条粗剪视频已通过落盘校验并导出完成！`
              : `导出结束：成功 ${results.length} 条，失败 ${failures.length} 条`,
          result: { results, failures },
          error: failures.length === tasks.length ? failures[0]?.error : null,
        });
      } catch (err) {
        jobManager.updateJob(job.id, {
          status: 'error',
          message: err?.message || '批量导出异常中断',
          error: err?.message || '批量导出异常中断',
          result: { results, failures },
        });
      }
    })();
  });

  return router;
}
