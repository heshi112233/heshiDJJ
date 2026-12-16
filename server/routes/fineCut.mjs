import path from 'node:path';
import express from 'express';
import {
  analyzeHighlights,
  extractHighlightKeywords,
  planDirectorStoryboard,
  resolveRoleConfig,
  testRoleConnection,
} from '../utils/aiClient.mjs';
import { generateBrollAsset } from '../utils/brollGenerator.mjs';
import { resolveOutputFilePath, runFineCutPipeline } from '../utils/ffmpegPipeline.mjs';
import { jobManager } from '../utils/jobManager.mjs';

export function createFineCutRouter() {
  const router = express.Router();

  /** 复刻 AutoClip：智能高光切片识别与爆款评分 */
  router.post('/highlights', async (req, res) => {
    try {
      const { segments = [], totalDuration = 0, aiConfig = {} } = req.body || {};
      const result = await analyzeHighlights(segments, totalDuration, aiConfig);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err?.message || '高光切片分析失败' });
    }
  });

  /** 复刻 VideoLingo + AutoBroll：自动提取 1.3x 放大高亮关键词 */
  router.post('/auto-keywords', async (req, res) => {
    try {
      const { segments = [], aiConfig = {} } = req.body || {};
      const result = await extractHighlightKeywords(segments, aiConfig);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err?.message || '关键词提取失败' });
    }
  });

  /** 剪辑总导演大模型：根据逐字稿策划全片分镜、Hook、倍速与 B-roll 清单 */
  router.post('/director-plan', async (req, res) => {
    try {
      const {
        segments = [],
        totalDuration = 15,
        visualStyle = 'black-gold',
        targetAspect = '9:16',
        aiConfig = {},
      } = req.body || {};
      const plan = await planDirectorStoryboard({
        segments,
        totalDuration,
        visualStyle,
        targetAspect,
        aiConfig,
      });
      res.json(plan);
    } catch (err) {
      res.status(500).json({ error: err?.message || '导演分镜策划失败' });
    }
  });

  /** B-roll 视觉生图模型：批量或单张重绘生成高清 B-roll 图片 / 高定信息卡 */
  router.post('/generate-broll', async (req, res) => {
    try {
      const {
        plans = [],
        visualStyle = 'black-gold',
        targetAspect = '9:16',
        aiConfig = {},
      } = req.body || {};

      if (!Array.isArray(plans) || plans.length === 0) {
        return res.status(400).json({ error: '缺少待生成的 B-roll 分镜条目' });
      }

      const imageConfig = resolveRoleConfig(aiConfig, 'imageGen');
      const items = await Promise.all(
        plans.map(async (plan) => {
          const generated = await generateBrollAsset({
            plan,
            visualStyle,
            targetAspect,
            imageConfig,
          });
          return {
            ...plan,
            path: generated.path,
            fileName: generated.fileName,
            source: generated.source,
            fallbackReason: generated.fallbackReason,
            kenBurns: true,
            status: 'ready',
          };
        })
      );

      res.json({ items });
    } catch (err) {
      res.status(500).json({ error: err?.message || 'B-roll 生成失败' });
    }
  });

  /** 测试多模型工位连通性 */
  router.post('/test-model', async (req, res) => {
    try {
      const { role = 'director', aiConfig = {} } = req.body || {};
      const result = await testRoleConnection(role, aiConfig);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err?.message || '连通性测试失败' });
    }
  });

  /** 执行多轨非线性时间轴全链路精剪合成渲染 */
  router.post('/export', async (req, res) => {
    const {
      filePath,
      displayName,
      outputDir = '',
      clips = [],
      timeline = null,
      config = {},
      subtitles = [],
      preferredEncoder = 'h264_nvenc',
    } = req.body || {};

    if (!filePath) {
      return res.status(400).json({ error: '缺少源视频 filePath' });
    }

    const renderQueue = Array.isArray(clips) && clips.length > 0
      ? clips
      : [{ id: 'full', title: '精剪成片', start: 0, end: null, hookText: config.hookText || '' }];

    const job = jobManager.createJob('fine-cut-export', { totalCount: renderQueue.length });
    res.json({ jobId: job.id });

    (async () => {
      const results = [];
      const failures = [];
      try {
        const targetDir = outputDir && outputDir.trim()
          ? path.resolve(outputDir.trim())
          : path.join(path.dirname(filePath), 'AI 精剪');

        const rawName = displayName || path.basename(filePath);
        const baseNoExt = path.basename(rawName, path.extname(rawName));

        for (let i = 0; i < renderQueue.length; i++) {
          const clip = renderQueue[i];
          const suffix = renderQueue.length > 1 ? `_${clip.title || `切片${i + 1}`}` : '_精剪';
          const outFile = await resolveOutputFilePath(targetDir, `${baseNoExt}${suffix}`, '.mp4', false);

          try {
            const resData = await runFineCutPipeline({
              inputPath: filePath,
              outputPath: outFile,
              clipStart: clip.start ?? 0,
              clipEnd: clip.end ?? null,
              // 仅在导出整片时应用 V1 时间轴切片/变速，或始终保留 V2 多条 B-roll
              timeline: renderQueue.length === 1 ? timeline : (timeline ? { ...timeline, videoClips: [] } : null),
              targetAspect: config.targetAspect || '9:16',
              bgMode: config.bgMode || 'auto-dynamic',
              enableAutoZoom: config.enableAutoZoom !== false,
              zoomStrength: Number(config.zoomStrength ?? 0.12),
              zoomIntervalSec: Number(config.zoomIntervalSec ?? 6),
              brollPath: config.brollPath || null,
              brollStart: Number(config.brollStart ?? 2),
              brollEnd: Number(config.brollEnd ?? 5),
              bgmPath: config.bgmPath || null,
              bgmVolume: Number(config.bgmVolume ?? 0.22),
              bgmDucking: config.bgmDucking !== false,
              subtitles,
              subtitlePresetId: config.subtitlePresetId || 'black-gold',
              highlightWords: config.highlightWords || [],
              enableKeywordBoost: config.enableKeywordBoost !== false,
              enableLineSplit: config.enableLineSplit !== false,
              showTitle: Boolean(config.showTitle),
              titleText: config.titleText || '',
              showHook: Boolean(config.showHook),
              hookText: clip.hookText || config.hookText || '',
              hookDurationSec: Number(config.hookDurationSec ?? 3),
              showIpBadge: Boolean(config.showIpBadge) && Boolean((config.ipBadgeText || '').trim()),
              ipBadgeText: (config.ipBadgeText || '').trim(),
              showProgressBar: Boolean(config.showProgressBar),
              progressStyle: config.progressStyle || 'minimal',
              chapterCount: Number(config.chapterCount ?? 4),
              overlayLayout: config.overlayLayout || {},
              preferredEncoder,
              exportSrt: config.exportSrt !== false,
              onProgress: (pct, msg) => {
                const overall = Math.min(99, Math.round(((i + pct / 100) / renderQueue.length) * 100));
                jobManager.updateJob(job.id, {
                  progress: overall,
                  message: `[${i + 1}/${renderQueue.length}] ${clip.title || '精剪成片'}: ${msg}`,
                });
              },
            });

            results.push({
              id: clip.id,
              title: clip.title || '精剪成片',
              outputPath: resData.outputPath,
              srtOutputPath: resData.srtOutputPath,
              duration: resData.verifiedMeta.duration,
              width: resData.verifiedMeta.width,
              height: resData.verifiedMeta.height,
              sizeBytes: resData.verifiedMeta.sizeBytes,
            });
          } catch (err) {
            failures.push({
              id: clip.id,
              title: clip.title || '精剪成片',
              error: err?.message || '精剪合成失败',
            });
          }
        }

        jobManager.updateJob(job.id, {
          status: failures.length === renderQueue.length ? 'error' : 'done',
          progress: 100,
          message:
            failures.length === 0
              ? `精剪合成完成！共生成 ${results.length} 条成片`
              : `精剪结束：成功 ${results.length} 条，失败 ${failures.length} 条`,
          result: { results, failures },
          error: failures.length === renderQueue.length ? failures[0]?.error : null,
        });
      } catch (err) {
        jobManager.updateJob(job.id, {
          status: 'error',
          message: err?.message || '精剪合成异常',
          error: err?.message || '精剪合成异常',
        });
      }
    })();
  });

  return router;
}
