import React, { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Cloud,
  Copy,
  Cpu,
  KeyRound,
  Lock,
  Radio,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import {
  AgentControlStatus,
  ComputeLeadMode,
  TakeoverPreset,
  fetchTakeoverPrompt,
} from '../services/api';
import { buildStaticTakeoverPrompt } from '../data/presets';

interface AgentBridgeModalProps {
  open: boolean;
  onClose: () => void;
  controlStatus: AgentControlStatus | null;
  onToggleControl: (enabled: boolean) => void;
  onChangeComputeMode: (mode: ComputeLeadMode) => void;
  onSaveToken: (token: string) => void;
}

const MCP_CONFIG_SNIPPET = JSON.stringify(
  {
    mcpServers: {
      'heshi-video-studio': {
        command: 'node',
        args: [
          'C:\\Users\\尚大剪辑\\.gemini\\antigravity\\scratch\\heshi-video-studio\\server\\mcp.mjs',
        ],
        env: {
          HESHI_STUDIO_URL: 'http://127.0.0.1:3179',
        },
      },
    },
  },
  null,
  2
);

const PRESET_TABS: { key: TakeoverPreset; label: string }[] = [
  { key: 'all', label: '全能剪辑接管（推荐）' },
  { key: 'fine', label: 'AI 导演精剪 + B-roll' },
  { key: 'rough', label: '批量粗剪去气口' },
];

export const AgentBridgeModal: React.FC<AgentBridgeModalProps> = ({
  open,
  onClose,
  controlStatus,
  onToggleControl,
  onChangeComputeMode,
  onSaveToken,
}) => {
  const [tokenInput, setTokenInput] = useState('');
  const [savedTokenCache, setSavedTokenCache] = useState('');
  const [includeTokenInPrompt, setIncludeTokenInPrompt] = useState(true);
  const [preset, setPreset] = useState<TakeoverPreset>('all');
  const [promptText, setPromptText] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    fetchTakeoverPrompt(preset)
      .then((res) => setPromptText(res.prompt || buildStaticTakeoverPrompt(preset)))
      .catch(() => setPromptText(buildStaticTakeoverPrompt(preset)));
  }, [open, preset, controlStatus?.hasToken, controlStatus?.computeMode]);

  if (!open) return null;

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 2000);
    });
  };

  const handleCopyPrompt = () => {
    let finalText = promptText;
    if (includeTokenInPrompt && savedTokenCache) {
      finalText = finalText.replace('<你的接管密钥>', savedTokenCache);
    }
    copyText('takeover_prompt', finalText);
  };

  const enabled = controlStatus?.controlEnabled !== false;
  const computeMode = controlStatus?.computeMode || 'desktop_cloud';
  const logs = controlStatus?.recentLogs || [];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
            <Bot className="w-4 h-4 text-emerald-400" />
            <span>桌面 AI 统一接管中心（内置接管口令 + MCP + REST）</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs overflow-y-auto flex-1">
          {/* 置顶最显眼区块：内置一键复制大模型接管口令 */}
          <div className="p-4 rounded-xl border border-amber-400/50 bg-gradient-to-br from-amber-500/15 via-zinc-950 to-zinc-950 space-y-3 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-black text-sm text-amber-200 flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  <span>大模型接管口令（复制发给 Antigravity / GPT / Claude 即可直接开剪）</span>
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  下方口令已内置接口地址、操作铁律与 14 项时间轴指令，你也可直接在框内末尾追加本次具体要求。
                </div>
              </div>

              <button
                onClick={handleCopyPrompt}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:brightness-105 text-zinc-950 font-black text-xs flex items-center gap-1.5 shadow-md shadow-amber-500/20 shrink-0"
              >
                {copiedKey === 'takeover_prompt' ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>已复制！直接粘贴给大模型即可</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>一键复制接管口令</span>
                  </>
                )}
              </button>
            </div>

            {/* 3 套口令场景切换 */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-zinc-900 p-1 rounded-lg border border-zinc-800">
                {PRESET_TABS.map((tab) => (
                  <button
                    key={tab.key}
                    onClick={() => setPreset(tab.key)}
                    className={`px-2.5 py-1 rounded text-[11px] transition ${
                      preset === tab.key
                        ? 'bg-amber-400 text-zinc-950 font-bold'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {controlStatus?.hasToken && savedTokenCache && (
                <label className="flex items-center gap-1.5 text-[11px] text-amber-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeTokenInPrompt}
                    onChange={(e) => setIncludeTokenInPrompt(e.target.checked)}
                    className="accent-amber-400"
                  />
                  <span>复制时自动填入我设置的密钥</span>
                </label>
              )}
            </div>

            <textarea
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              rows={8}
              className="w-full bg-zinc-950/90 border border-zinc-800 focus:border-amber-400 rounded-xl p-3 text-[11px] text-zinc-200 font-mono leading-relaxed focus:outline-none resize-y"
            />
          </div>

          {/* 算力主导模式选择：默认桌面 AI 云端算力主导 */}
          <div className="p-3.5 rounded-xl border border-sky-500/35 bg-sky-500/5 space-y-2">
            <div className="font-bold text-zinc-100 flex items-center gap-1.5">
              <Cloud className="w-4 h-4 text-sky-400" />
              <span>接管算力主导模式（默认：桌面 AI 云端算力为主）</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <button
                onClick={() => onChangeComputeMode('desktop_cloud')}
                className={`p-2.5 rounded-xl border text-left transition ${
                  computeMode === 'desktop_cloud'
                    ? 'bg-sky-500/15 border-sky-400 text-zinc-100'
                    : 'bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <div className="font-bold flex items-center justify-between">
                  <span className="flex items-center gap-1"><Cloud className="w-3.5 h-3.5 text-sky-400" /> 桌面 AI 云端算力主导</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-400 text-zinc-950 font-black">推荐</span>
                </div>
                <div className="text-[10px] text-zinc-400 mt-1 leading-snug">
                  由接管的 GPT / Claude / Antigravity 用自身云端大脑看片、审稿、策划分镜并生图，工作台零消耗 API Key，专注多轨时间轴与自适应硬件渲染。
                </div>
              </button>

              <button
                onClick={() => onChangeComputeMode('studio_api')}
                className={`p-2.5 rounded-xl border text-left transition ${
                  computeMode === 'studio_api'
                    ? 'bg-amber-500/15 border-amber-400 text-zinc-100'
                    : 'bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <div className="font-bold flex items-center gap-1">
                  <Cpu className="w-3.5 h-3.5 text-amber-400" /> 工作台内置 API 协同
                </div>
                <div className="text-[10px] text-zinc-400 mt-1 leading-snug">
                  允许桌面 AI 直接调度工作台「多模型编排」里填写的本地 API Key 来跑转写与生图。
                </div>
              </button>
            </div>
          </div>

          {/* 接管总开关与实时状态 */}
          <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/70 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="font-bold text-zinc-100 flex items-center gap-2">
                <Radio className={`w-4 h-4 ${enabled ? 'text-emerald-400 animate-pulse' : 'text-zinc-500'}`} />
                <span>{enabled ? '已开放桌面 AI 实时接管（双向画面同步中）' : '已暂停 AI 接管（仅允许只读状态查询）'}</span>
              </div>
              <div className="text-[11px] text-zinc-400">
                外部 AI 发起剪辑、分割、变速、生图上轨或画布拖拽时，工作台画面与时间轴会实时同步刷新。
              </div>
            </div>

            <button
              onClick={() => onToggleControl(!enabled)}
              className={`px-3.5 py-1.5 rounded-xl font-bold transition ${
                enabled
                  ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 hover:bg-emerald-500/30'
                  : 'bg-red-500/20 border border-red-400/50 text-red-300 hover:bg-red-500/30'
              }`}
            >
              {enabled ? '点击暂停接管' : '恢复允许接管'}
            </button>
          </div>

          {/* 方式一：标准 MCP 接入 */}
          <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-zinc-100 flex items-center gap-1.5">
                <Terminal className="w-4 h-4 text-amber-400" />
                进阶接入：标准 MCP 协议挂载（Claude Desktop / Cursor / Codex / Antigravity）
              </span>
              <button
                onClick={() => copyText('mcp', MCP_CONFIG_SNIPPET)}
                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-amber-300 font-semibold flex items-center gap-1"
              >
                {copiedKey === 'mcp' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedKey === 'mcp' ? '已复制' : '复制 Stdio MCP 配置'}</span>
              </button>
            </div>
            <pre className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-300 overflow-x-auto font-mono">
              {MCP_CONFIG_SNIPPET}
            </pre>
            <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span>HTTP MCP 端点：</span>
              <button
                onClick={() => copyText('mcpHttp', 'http://127.0.0.1:3179/mcp')}
                className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-sky-300 font-mono flex items-center gap-1"
              >
                <span>http://127.0.0.1:3179/mcp</span>
                {copiedKey === 'mcpHttp' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>
          </div>

          {/* 方式二：GPT / REST / OpenAPI 接入 */}
          <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 space-y-2">
            <div className="font-bold text-zinc-100 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-sky-400" />
              REST / OpenAI Tools / OpenAPI 3.1 端点
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
              {[
                { k: 'state', label: '读取状态 GET', val: 'http://127.0.0.1:3179/api/agent/state' },
                { k: 'exec', label: '执行剪辑 POST', val: 'http://127.0.0.1:3179/api/agent/execute' },
                { k: 'tools', label: 'OpenAI Tools Schema', val: 'http://127.0.0.1:3179/api/agent/tools' },
                { k: 'openapi', label: 'OpenAPI 3.1 规范', val: 'http://127.0.0.1:3179/api/agent/openapi.json' },
              ].map((row) => (
                <div
                  key={row.k}
                  className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-zinc-400">{row.label}</div>
                    <div className="font-mono text-sky-300 truncate">{row.val}</div>
                  </div>
                  <button
                    onClick={() => copyText(row.k, row.val)}
                    className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 shrink-0"
                  >
                    {copiedKey === row.k ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* 可选保护令牌 */}
          <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-zinc-400" />
              <div>
                <div className="font-semibold text-zinc-200">
                  可选接管密钥（当前：{controlStatus?.hasToken ? '已启用校验' : '本机免密'}）
                </div>
                <div className="text-[10px] text-zinc-500">留空则允许本机 AI 免密直连，填入后需携带 Bearer Token</div>
              </div>
            </div>
            <div className="flex gap-1.5">
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="输入新密钥或留空清空"
                className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-100 focus:outline-none focus:border-amber-400"
              />
              <button
                onClick={() => {
                  setSavedTokenCache(tokenInput.trim());
                  onSaveToken(tokenInput);
                  setTokenInput('');
                }}
                className="px-3 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-semibold"
              >
                应用
              </button>
            </div>
          </div>

          {/* 实时接管审计日志 */}
          <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 space-y-2">
            <div className="font-bold text-zinc-200">最近 AI 接管操作日志 ({logs.length})</div>
            {logs.length === 0 ? (
              <div className="text-zinc-500 text-[11px] py-2">暂无外部 AI 接管记录。接管后每步动作都会在此实时显示。</div>
            ) : (
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {logs.map((l) => (
                  <div
                    key={l.id}
                    className="px-2.5 py-1.5 rounded bg-zinc-900 border border-zinc-800/80 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono shrink-0">
                        {l.caller}
                      </span>
                      <span className="text-zinc-200 truncate">{l.summary || l.action}</span>
                    </div>
                    <span className="text-[10px] text-zinc-500 font-mono shrink-0">
                      {new Date(l.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950/70 flex justify-end shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-bold"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
