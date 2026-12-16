import cors from 'cors';
import express from 'express';
import { createAgentRouter, createMcpHttpHandler } from './routes/agent.mjs';
import { createFineCutRouter } from './routes/fineCut.mjs';
import { createMediaRouter } from './routes/media.mjs';
import { createRoughCutRouter } from './routes/roughCut.mjs';
import { DEFAULT_DYNAMIC_BG_PATH, fileExists } from './utils/ffmpegPipeline.mjs';
import { detectRuntimeCapabilities } from './utils/ffprobe.mjs';
import { jobManager } from './utils/jobManager.mjs';

const app = express();
const PORT = Number(process.env.PORT || 3179);

app.use(cors());
app.use(express.json({ limit: '25mb' }));

/** 健康检查与本机硬件/FFmpeg能力探测 */
app.get('/api/health', async (_req, res) => {
  const [caps, hasDynamicBg] = await Promise.all([
    detectRuntimeCapabilities(),
    fileExists(DEFAULT_DYNAMIC_BG_PATH),
  ]);
  res.json({
    ok: true,
    name: '鹤诗的短视频剪辑工作台引擎',
    ffmpegVersion: caps.ffmpegVersion,
    gpuNames: caps.gpuNames,
    primaryGpu: caps.primaryGpu,
    encoders: caps.encoders,
    preferredEncoder: caps.preferredEncoder,
    encoderSummary: caps.encoderSummary,
    hasBuiltinDynamicBg: hasDynamicBg,
    builtinDynamicBgPath: DEFAULT_DYNAMIC_BG_PATH,
    agentBridge: {
      restBase: `http://127.0.0.1:${PORT}/api/agent`,
      mcpHttp: `http://127.0.0.1:${PORT}/mcp`,
      openApi: `http://127.0.0.1:${PORT}/api/agent/openapi.json`,
      toolsSchema: `http://127.0.0.1:${PORT}/api/agent/tools`,
    },
  });
});

/** SSE 实时任务进度订阅 */
app.get('/api/jobs/:id/events', (req, res) => {
  const jobId = req.params.id;
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  jobManager.subscribe(jobId, res);
  req.on('close', () => {
    jobManager.unsubscribe(jobId, res);
  });
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobManager.getJob(req.params.id);
  if (!job) return res.status(404).json({ error: '任务不存在' });
  res.json(job);
});

app.use('/api/media', createMediaRouter());
app.use('/api/rough-cut', createRoughCutRouter());
app.use('/api/fine-cut', createFineCutRouter());
app.use('/api/agent', createAgentRouter());
app.post('/mcp', createMcpHttpHandler());

app.listen(PORT, '127.0.0.1', () => {
  console.log(`[鹤诗引擎] 本地视频处理服务已启动 -> http://127.0.0.1:${PORT}`);
  console.log(`[AI 接管桥] HTTP MCP: http://127.0.0.1:${PORT}/mcp | REST: http://127.0.0.1:${PORT}/api/agent`);
});
