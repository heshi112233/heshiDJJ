import React, { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Image as ImageIcon,
  Key,
  Layers,
  Loader2,
  Mic,
  Sparkles,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { PROVIDER_PRESETS } from '../data/presets';
import { testModelConnection } from '../services/api';
import { AiSettings, ModelRoleConfig, ModelRoleKey, RuntimeHealth } from '../types/studio';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AiSettings;
  onChange: (next: AiSettings) => void;
  health: RuntimeHealth | null;
}

const ROLE_META: {
  key: ModelRoleKey;
  title: string;
  desc: string;
  icon: React.ReactNode;
}[] = [
  {
    key: 'asr',
    title: '① 语音转写工位（ASR）',
    desc: '负责高速音频转写与精确句级时间戳对齐',
    icon: <Mic className="w-4 h-4 text-sky-400" />,
  },
  {
    key: 'director',
    title: '② 剪辑总导演（强推理 LLM）',
    desc: '负责全片分镜编排、B-roll 策划、AutoClip 评分与 NG 审修',
    icon: <Sparkles className="w-4 h-4 text-amber-400" />,
  },
  {
    key: 'imageGen',
    title: '③ B-roll 视觉生图工位（Image Gen）',
    desc: '根据导演分镜 Prompt 批量生成高清无水印口播配图与大片',
    icon: <ImageIcon className="w-4 h-4 text-emerald-400" />,
  },
  {
    key: 'polish',
    title: '④ 字幕与包装精修（轻量高速 LLM）',
    desc: '负责关键词 1.3× 高亮提取、标题钩子与短行断句润色',
    icon: <Wand2 className="w-4 h-4 text-purple-400" />,
  },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  onChange,
  health,
}) => {
  const [testingRole, setTestingRole] = useState<ModelRoleKey | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; msg: string }>>({});

  if (!open) return null;

  const updateShared = (patch: Partial<AiSettings['sharedGateway']>) => {
    onChange({
      ...settings,
      sharedGateway: { ...settings.sharedGateway, ...patch },
    });
  };

  const updateRole = (role: ModelRoleKey, patch: Partial<ModelRoleConfig>) => {
    onChange({
      ...settings,
      [role]: { ...settings[role], ...patch },
    });
  };

  const handleTest = async (role: ModelRoleKey) => {
    setTestingRole(role);
    try {
      const res = await testModelConnection(role, settings);
      setTestResults((prev) => ({ ...prev, [role]: { ok: true, msg: res.message } }));
    } catch (err: any) {
      setTestResults((prev) => ({ ...prev, [role]: { ok: false, msg: err?.message || '失败' } }));
    } finally {
      setTestingRole(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-4xl rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
            <Layers className="w-4 h-4 text-amber-400" />
            <span>API 多模型分工编排中心（4 工位协同）</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs overflow-y-auto flex-1">
          {/* 顶部：共享聚合网关 */}
          <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Key className="w-4 h-4 text-amber-400" />
                <span className="font-bold text-zinc-100">共享聚合网关（如 OneAPI / OpenRouter / 同厂商全能 Key）</span>
              </div>
              <label className="flex items-center gap-1.5 cursor-pointer text-amber-300 font-semibold">
                <input
                  type="checkbox"
                  checked={settings.sharedGateway.enabled}
                  onChange={(e) => updateShared({ enabled: e.target.checked })}
                  className="accent-amber-400 w-4 h-4"
                />
                <span>启用全局共享 Key 继承</span>
              </label>
            </div>

            {settings.sharedGateway.enabled && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                <input
                  type="text"
                  value={settings.sharedGateway.baseUrl}
                  onChange={(e) => updateShared({ baseUrl: e.target.value })}
                  placeholder="聚合网关 Base URL（如 https://api.openai.com/v1）"
                  className="bg-zinc-950 border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-1.5 text-zinc-100 focus:outline-none"
                />
                <input
                  type="password"
                  value={settings.sharedGateway.apiKey}
                  onChange={(e) => updateShared({ apiKey: e.target.value })}
                  placeholder="共享 API Key（各工位留空时自动继承）"
                  className="bg-zinc-950 border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-1.5 text-zinc-100 focus:outline-none"
                />
              </div>
            )}

            <div className="text-[11px] text-zinc-400">
              提示：未配置任何 Key 也可使用离线粗剪、时间轴剪辑、高定信息卡 B-roll 生成、字幕与 GPU 导出；配置不同强项模型后可发挥多模型协同上限。
            </div>
          </div>

          {/* 四大工位独立配置卡片 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {ROLE_META.map((meta) => {
              const roleCfg = settings[meta.key];
              const presets = PROVIDER_PRESETS[meta.key];
              const testRes = testResults[meta.key];

              return (
                <div
                  key={meta.key}
                  className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/70 space-y-2.5 flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-zinc-100 flex items-center gap-1.5">
                          {meta.icon}
                          <span>{meta.title}</span>
                        </div>
                        <div className="text-[11px] text-zinc-400 mt-0.5">{meta.desc}</div>
                      </div>
                      <button
                        onClick={() => handleTest(meta.key)}
                        disabled={testingRole === meta.key}
                        className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] flex items-center gap-1 shrink-0"
                      >
                        {testingRole === meta.key ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Zap className="w-3 h-3 text-amber-400" />
                        )}
                        <span>测试</span>
                      </button>
                    </div>

                    {/* 快捷服务商模板 */}
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-1">快捷服务商预设</label>
                      <select
                        value=""
                        onChange={(e) => {
                          const hit = presets.find((p) => p.id === e.target.value);
                          if (hit) {
                            updateRole(meta.key, {
                              provider: hit.provider,
                              baseUrl: hit.baseUrl,
                              model: hit.model,
                              useShared: false,
                            });
                          }
                        }}
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200 focus:outline-none focus:border-amber-400"
                      >
                        <option value="">-- 点击快速填入主流厂商模板 --</option>
                        {presets.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-zinc-500 mb-0.5">模型名称 (Model)</label>
                        <input
                          type="text"
                          value={roleCfg.model}
                          onChange={(e) => updateRole(meta.key, { model: e.target.value })}
                          className="w-full bg-zinc-900 border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-zinc-100 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-500 mb-0.5">接口协议</label>
                        <select
                          value={roleCfg.provider}
                          onChange={(e) => updateRole(meta.key, { provider: e.target.value })}
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-100"
                        >
                          <option value="openai">OpenAI 兼容 / 方舟 / 硅基</option>
                          {meta.key === 'imageGen' && <option value="gemini">Google Gemini 原生生图</option>}
                        </select>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <label className="text-[10px] text-zinc-500">独立 Base URL（留空继承共享网关）</label>
                        {settings.sharedGateway.enabled && (
                          <label className="flex items-center gap-1 text-[10px] text-amber-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={roleCfg.useShared}
                              onChange={(e) => updateRole(meta.key, { useShared: e.target.checked })}
                              className="accent-amber-400"
                            />
                            继承共享Key
                          </label>
                        )}
                      </div>
                      <input
                        type="text"
                        value={roleCfg.baseUrl}
                        onChange={(e) => updateRole(meta.key, { baseUrl: e.target.value })}
                        placeholder="https://..."
                        className="w-full bg-zinc-900 border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-zinc-100 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-0.5">独立 API Key（仅存本地浏览器）</label>
                      <input
                        type="password"
                        value={roleCfg.apiKey}
                        onChange={(e) => updateRole(meta.key, { apiKey: e.target.value })}
                        placeholder={
                          settings.sharedGateway.enabled && roleCfg.useShared
                            ? '当前留空将自动继承上方共享 Key'
                            : 'sk-...'
                        }
                        className="w-full bg-zinc-900 border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-zinc-100 focus:outline-none"
                      />
                    </div>
                  </div>

                  {testRes && (
                    <div
                      className={`text-[11px] px-2 py-1 rounded flex items-center gap-1 ${
                        testRes.ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'
                      }`}
                    >
                      {testRes.ok && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                      <span className="truncate">{testRes.msg}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* 硬件渲染编码器 */}
          <div className="p-3 rounded-xl border border-zinc-800 bg-zinc-950/60 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-zinc-200 font-semibold">
                <Cpu className="w-4 h-4 text-amber-400" />
                <span>视频硬件渲染引擎（FFmpeg {health?.ffmpegVersion || '检测中'}）</span>
              </div>
              <div className="text-[11px] text-zinc-400 pl-6">
                当前主机识别：{health?.encoderSummary || health?.primaryGpu || '待检测（默认按本机显卡/CPU 自动匹配）'}
              </div>
            </div>
            <select
              value={settings.preferredEncoder || 'auto'}
              onChange={(e) => onChange({ ...settings, preferredEncoder: e.target.value })}
              className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-zinc-100 focus:outline-none focus:border-amber-400"
            >
              <option value="auto">
                自动匹配当前主机硬件{health?.preferredEncoder ? `（推荐: ${health.preferredEncoder}）` : ''}
              </option>
              {(health?.encoders || ['h264_nvenc', 'h264_amf', 'h264_qsv', 'libx264']).map((enc) => {
                const labelMap: Record<string, string> = {
                  h264_nvenc: 'h264_nvenc（NVIDIA NVENC 硬件加速）',
                  h264_videotoolbox: 'h264_videotoolbox（Apple VideoToolbox 硬件加速）',
                  h264_amf: 'h264_amf（AMD AMF 硬件加速）',
                  h264_qsv: 'h264_qsv（Intel QSV 硬件加速）',
                  libx264: 'libx264（CPU 通用软编码兜底）',
                };
                return (
                  <option key={enc} value={enc}>
                    {labelMap[enc] || enc}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950/70 flex justify-end shrink-0">
          <button
            onClick={onClose}
            className="px-5 py-1.5 rounded-lg bg-gradient-to-r from-amber-400 to-orange-500 text-zinc-950 text-xs font-bold hover:brightness-105"
          >
            保存多模型编排配置
          </button>
        </div>
      </div>
    </div>
  );
};
