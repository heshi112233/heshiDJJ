#!/usr/bin/env node
/**
 * 鹤诗的短视频剪辑工作台 · 标准 Stdio MCP Server
 * 适配 Antigravity / Claude Desktop / Cursor / Codex 等任意 MCP 客户端
 * 智能联动：
 * - 若本地工作台服务 (127.0.0.1:3179) 正在运行，则实时转发指令并同步刷新工作台 UI；
 * - 若工作台未启动，则直接在本地无头执行剪辑管线。
 */
import { AGENT_TOOL_DEFINITIONS, executeAgentAction } from './utils/agentExecutor.mjs';

const STUDIO_BASE = process.env.HESHI_STUDIO_URL || 'http://127.0.0.1:3179';
const AGENT_TOKEN = process.env.HESHI_AGENT_TOKEN || '';

async function isLiveStudioAvailable() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 500);
    const res = await fetch(`${STUDIO_BASE}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function callToolUnified(name, args) {
  const live = await isLiveStudioAvailable();
  if (live) {
    const headers = { 'Content-Type': 'application/json' };
    if (AGENT_TOKEN) headers.Authorization = `Bearer ${AGENT_TOKEN}`;
    const res = await fetch(`${STUDIO_BASE}/api/agent/execute`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: name, args, caller: 'stdio-mcp' }),
    });
    const body = await res.json();
    if (!res.ok || !body.ok) {
      throw new Error(body?.error || `Studio HTTP ${res.status}`);
    }
    return { mode: 'live_studio_synced', ...body.data };
  }
  const localData = await executeAgentAction(name, args, 'stdio-mcp-headless');
  return { mode: 'headless_local', ...localData };
}

function sendJsonLine(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

async function handleRpcMessage(msg) {
  const { id, method, params } = msg || {};
  if (!method) return;

  // Notifications 无需响应
  if (id === undefined || id === null) {
    return;
  }

  try {
    if (method === 'initialize') {
      return sendJsonLine({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: {
            name: 'heshi-video-studio',
            version: '2.0.0',
          },
        },
      });
    }

    if (method === 'ping') {
      return sendJsonLine({ jsonrpc: '2.0', id, result: {} });
    }

    if (method === 'tools/list') {
      return sendJsonLine({
        jsonrpc: '2.0',
        id,
        result: { tools: AGENT_TOOL_DEFINITIONS },
      });
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const data = await callToolUnified(toolName, toolArgs);
      return sendJsonLine({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        },
      });
    }

    return sendJsonLine({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  } catch (err) {
    return sendJsonLine({
      jsonrpc: '2.0',
      id,
      result: {
        isError: true,
        content: [{ type: 'text', text: err?.message || 'Execution failed' }],
      },
    });
  }
}

// 解析标准 newline-delimited JSON-RPC 输入流
let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  while (true) {
    const nlIdx = buffer.indexOf('\n');
    if (nlIdx === -1) break;
    const line = buffer.slice(0, nlIdx).trim();
    buffer = buffer.slice(nlIdx + 1);
    if (!line || line.startsWith('Content-Length:')) continue;
    try {
      const msg = JSON.parse(line);
      handleRpcMessage(msg);
    } catch {
      // 忽略非 JSON 行
    }
  }
});
