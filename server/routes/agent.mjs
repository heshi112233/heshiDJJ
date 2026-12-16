import express from 'express';
import {
  AGENT_TOOL_DEFINITIONS,
  buildOpenAiToolsSchema,
  buildOpenApiSpec,
  executeAgentAction,
} from '../utils/agentExecutor.mjs';
import { workspaceStore } from '../utils/workspaceStore.mjs';

function requireAgentAuth(req, res, next) {
  if (!workspaceStore.verifyAuth(req)) {
    return res.status(401).json({ error: '接管认证失败：请提供有效的 Authorization Bearer Token 或 x-agent-token' });
  }
  next();
}

export function createAgentRouter() {
  const router = express.Router();

  /** 浏览器工作台 SSE 订阅外部 AI 操作推送 */
  router.get('/events', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    workspaceStore.subscribe(res);
    req.on('close', () => {
      workspaceStore.unsubscribe(res);
    });
  });

  /** 浏览器工作台主动同步状态到总线 */
  router.post('/sync', (req, res) => {
    const result = workspaceStore.syncFromFrontend(req.body || {});
    res.json(result);
  });

  /** 读取接管开关、在线客户端数与操作日志 */
  router.get('/control', (_req, res) => {
    res.json(workspaceStore.getControlStatus());
  });

  /** 修改接管开关、算力主导模式与可选保护 Token（仅工作台 UI 调用） */
  router.post('/control', (req, res) => {
    const { controlEnabled, authToken, computeMode } = req.body || {};
    const status = workspaceStore.setControlSettings({ controlEnabled, authToken, computeMode });
    res.json(status);
  });

  /** 外部 AI 获取当前工作台完整状态快照 */
  router.get('/state', requireAgentAuth, (_req, res) => {
    res.json(workspaceStore.getCompactSnapshot());
  });

  /** OpenAI Function Calling / Tool Calling 标准 Schema */
  router.get('/tools', (_req, res) => {
    res.json({
      tools: buildOpenAiToolsSchema(),
      mcpTools: AGENT_TOOL_DEFINITIONS,
    });
  });

  /** ChatGPT Actions / REST 客户端标准 OpenAPI 3.1 描述 */
  router.get('/openapi.json', (req, res) => {
    const host = req.get('host') || '127.0.0.1:3179';
    res.json(buildOpenApiSpec(`${req.protocol}://${host}`));
  });

  /** 获取即拷即用的大模型接管口令 */
  router.get('/takeover-prompt', (req, res) => {
    const preset = String(req.query?.preset || 'all');
    res.json({
      preset,
      hasToken: Boolean(workspaceStore.authToken),
      prompt: workspaceStore.getTakeoverPrompt(preset),
    });
  });

  /** 外部 AI 统一执行剪辑动作入口 */
  router.post('/execute', requireAgentAuth, async (req, res) => {
    try {
      const { action, args = {}, caller = 'rest-agent' } = req.body || {};
      if (!action) {
        return res.status(400).json({ error: '缺少 action 参数' });
      }
      const data = await executeAgentAction(action, args, caller);
      res.json({
        ok: true,
        action,
        version: workspaceStore.version,
        data,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err?.message || '接管指令执行失败',
      });
    }
  });

  return router;
}

/**
 * 标准 HTTP MCP (Model Context Protocol) JSON-RPC 2.0 端点（挂载于 /mcp）
 * 支持 Claude / Codex / Antigravity / Cursor 等 HTTP MCP 客户端直接连接
 */
export function createMcpHttpHandler() {
  return async (req, res) => {
    if (!workspaceStore.verifyAuth(req)) {
      return res.status(401).json({
        jsonrpc: '2.0',
        id: req.body?.id ?? null,
        error: { code: -32001, message: 'Unauthorized agent token' },
      });
    }

    const msg = req.body || {};
    const { id = null, method, params = {} } = msg;

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return res.status(204).end();
    }

    try {
      if (method === 'initialize') {
        return res.json({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: {
              name: 'heshi-video-studio-mcp',
              version: '2.0.0',
            },
          },
        });
      }

      if (method === 'ping') {
        return res.json({ jsonrpc: '2.0', id, result: {} });
      }

      if (method === 'tools/list') {
        return res.json({
          jsonrpc: '2.0',
          id,
          result: { tools: AGENT_TOOL_DEFINITIONS },
        });
      }

      if (method === 'tools/call') {
        const toolName = params?.name;
        const toolArgs = params?.arguments || {};
        const data = await executeAgentAction(toolName, toolArgs, 'http-mcp');
        return res.json({
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ ok: true, data }, null, 2),
              },
            ],
          },
        });
      }

      return res.status(400).json({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    } catch (err) {
      return res.json({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: err?.message || 'Tool execution failed' }],
        },
      });
    }
  };
}
