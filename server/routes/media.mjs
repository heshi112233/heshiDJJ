import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { TEMP_ROOT } from '../utils/ffmpegPipeline.mjs';
import { isIgnoredSystemFile, isSupportedAssetExt, probeMedia, scanMediaPath } from '../utils/ffprobe.mjs';
import { extractTimelineAssets } from '../utils/timelineThumbnails.mjs';

const UPLOAD_DIR = path.join(TEMP_ROOT, 'uploads');

const storage = multer.diskStorage({
  destination: async (_req, _file, cb) => {
    try {
      await fsp.mkdir(UPLOAD_DIR, { recursive: true });
      cb(null, UPLOAD_DIR);
    } catch (err) {
      cb(err);
    }
  },
  filename: (_req, file, cb) => {
    const decoded = Buffer.from(file.originalname || 'file', 'latin1').toString('utf8');
    const safeName = decoded.replace(/[<>:"/\\|?*]+/g, '_');
    cb(null, `${Date.now()}_${crypto.randomBytes(2).toString('hex')}_${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 4 * 1024 * 1024 * 1024 },
});

export function createMediaRouter() {
  const router = express.Router();

  /** 扫描本地文件或整文件夹（自动过滤 macOS ._* 与隐藏文件） */
  router.post('/scan', async (req, res) => {
    try {
      const targetPath = String(req.body?.targetPath || '').trim().replace(/^["']|["']$/g, '');
      if (!targetPath) {
        return res.status(400).json({ error: '请输入有效的本地视频文件或文件夹路径。' });
      }
      const result = await scanMediaPath(targetPath);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err?.message || '扫描目录失败，请确认路径是否存在。' });
    }
  });

  /** 抽取主视频连续胶片缩略图与 PCM 音频波形供多轨时间轴使用 */
  router.post('/timeline-assets', async (req, res) => {
    try {
      const { filePath, mediaId } = req.body || {};
      if (!filePath) return res.status(400).json({ error: '缺少 filePath' });
      const assets = await extractTimelineAssets(filePath, mediaId);
      res.json(assets);
    } catch (err) {
      res.status(500).json({ error: err?.message || '时间轴缩略图与波形提取失败' });
    }
  });

  /** 拖拽或选择上传视频 / B-roll / BGM 到本地工作区缓存 */
  router.post('/upload', upload.array('files', 40), async (req, res) => {
    try {
      const kind = String(req.body?.kind || 'video');
      const files = Array.isArray(req.files) ? req.files : [];
      const items = [];
      const skipped = [];

      for (const f of files) {
        const origName = Buffer.from(f.originalname || f.filename, 'latin1').toString('utf8');
        if (isIgnoredSystemFile(origName) || !isSupportedAssetExt(origName, kind === 'any' ? 'any' : kind)) {
          skipped.push(origName);
          await fsp.rm(f.path, { force: true }).catch(() => {});
          continue;
        }
        if (kind === 'video' || isSupportedAssetExt(origName, 'video')) {
          const meta = await probeMedia(f.path);
          items.push({ ...meta, displayName: origName });
        } else {
          items.push({
            id: crypto.randomBytes(4).toString('hex'),
            path: path.resolve(f.path),
            name: origName,
            sizeBytes: f.size,
          });
        }
      }

      res.json({ items, skipped });
    } catch (err) {
      res.status(500).json({ error: err?.message || '上传素材处理失败' });
    }
  });

  /** 支持 Range 的本地音视频与图片流 */
  router.get('/stream', async (req, res) => {
    try {
      const filePath = String(req.query.path || '');
      if (!filePath) return res.status(400).send('缺少 path 参数');
      const absPath = path.resolve(filePath);
      const stat = await fsp.stat(absPath);
      const ext = path.extname(absPath).toLowerCase();

      const mimeMap = {
        '.mp4': 'video/mp4',
        '.mov': 'video/quicktime',
        '.mkv': 'video/x-matroska',
        '.webm': 'video/webm',
        '.m4v': 'video/mp4',
        '.mp3': 'audio/mpeg',
        '.wav': 'audio/wav',
        '.m4a': 'audio/mp4',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
      };
      const contentType = mimeMap[ext] || 'application/octet-stream';
      const range = req.headers.range;

      if (range && stat.size > 0) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
        const chunksize = end - start + 1;
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunksize,
          'Content-Type': contentType,
        });
        fs.createReadStream(absPath, { start, end }).pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Length': stat.size,
          'Content-Type': contentType,
        });
        fs.createReadStream(absPath).pipe(res);
      }
    } catch (err) {
      res.status(404).send(err?.message || '媒体文件不存在');
    }
  });

  router.get('/download', async (req, res) => {
    try {
      const filePath = String(req.query.path || '');
      if (!filePath) return res.status(400).send('缺少 path 参数');
      const absPath = path.resolve(filePath);
      await fsp.access(absPath);
      res.download(absPath, path.basename(absPath));
    } catch {
      res.status(404).send('文件不存在');
    }
  });

  router.post('/open-folder', async (req, res) => {
    try {
      const target = String(req.body?.path || '');
      if (!target) return res.status(400).json({ error: '缺少 path' });
      const abs = path.resolve(target);
      const stat = await fsp.stat(abs);
      if (process.platform === 'win32') {
        if (stat.isDirectory()) {
          spawn('explorer', [abs], { detached: true, stdio: 'ignore' }).unref();
        } else {
          spawn('explorer', ['/select,', abs], { detached: true, stdio: 'ignore' }).unref();
        }
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err?.message || '打开目录失败' });
    }
  });

  return router;
}
