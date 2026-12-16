import React from 'react';
import {
  Bot,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  Layers,
  Scissors,
  Sparkles,
} from 'lucide-react';
import { AspectRatioTarget, RuntimeHealth, WorkflowMode } from '../types/studio';

interface TopBarProps {
  mode: WorkflowMode;
  onModeChange: (m: WorkflowMode) => void;
  targetAspect: AspectRatioTarget;
  onAspectChange: (a: AspectRatioTarget) => void;
  showSafeZones: boolean;
  onToggleSafeZones: () => void;
  health: RuntimeHealth | null;
  configuredModelCount: number;
  agentControlEnabled: boolean;
  agentComputeMode: 'desktop_cloud' | 'studio_api';
  onCopyTakeoverPrompt: () => void;
  onOpenAgentBridge: () => void;
  onOpenSettings: () => void;
}

const ASPECT_OPTIONS: { key: AspectRatioTarget; label: string; hint: string }[] = [
  { key: '9:16', label: '9:16 竖屏', hint: '抖音 / 小红书 / 视频号 (1080×1920)' },
  { key: '3:4', label: '3:4 竖屏', hint: '小红书 / 信息流 (1080×1440)' },
  { key: '16:9', label: '16:9 横屏', hint: 'B站 / YouTube (1920×1080)' },
  { key: 'original', label: '贴合原片', hint: '保持原片分辨率与比例' },
];

export const TopBar: React.FC<TopBarProps> = ({
  mode,
  onModeChange,
  targetAspect,
  onAspectChange,
  showSafeZones,
  onToggleSafeZones,
  health,
  configuredModelCount,
  agentControlEnabled,
  agentComputeMode,
  onCopyTakeoverPrompt,
  onOpenAgentBridge,
  onOpenSettings,
}) => {
  const isHwAccel = Boolean(health?.preferredEncoder && health.preferredEncoder !== 'libx264');
  const hwBadgeLabel = !health
    ? '静态预览模式'
    : health.preferredEncoder === 'h264_nvenc'
      ? 'NVENC 加速'
      : health.preferredEncoder === 'h264_videotoolbox'
        ? 'VideoToolbox'
        : health.preferredEncoder === 'h264_amf'
          ? 'AMF 加速'
          : health.preferredEncoder === 'h264_qsv'
            ? 'QSV 加速'
            : 'CPU 渲染';

  return (
    <header className="h-14 shrink-0 border-b border-zinc-800 bg-zinc-900/95 backdrop-blur px-4 flex items-center justify-between gap-3">
      {/* 左侧品牌 */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-400 to-orange-500 text-zinc-950 text-xs font-black flex items-center justify-center shadow-lg shadow-amber-500/20 shrink-0">
          鹤诗
        </div>
        <div className="leading-tight truncate">
          <div className="text-sm font-bold text-zinc-100 flex items-center gap-1.5">
            <span className="truncate">鹤诗的短视频剪辑工作台</span>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 hidden sm:inline-block">
              V2.0 多轨 + 多模型
            </span>
          </div>
          <div className="text-[11px] text-zinc-400 hidden xl:block">
            剪映式多轨时间轴 · 四工位多模型协同 · 自动生成高级感 B-roll
          </div>
        </div>
      </div>

      {/* 中间工作流切换 + 画幅 */}
      <div className="flex items-center gap-2">
        <div className="flex items-center bg-zinc-950 p-1 rounded-xl border border-zinc-800 gap-1">
          <button
            onClick={() => onModeChange('rough')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
              mode === 'rough'
                ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-zinc-950 shadow'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70'
            }`}
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>① 自动化批量粗剪</span>
          </button>
          <button
            onClick={() => onModeChange('fine')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
              mode === 'fine'
                ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-zinc-950 shadow'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>② 多轨精剪 + AI 导演</span>
          </button>
        </div>

        {mode === 'fine' && (
          <div className="hidden lg:flex items-center bg-zinc-950 p-1 rounded-xl border border-zinc-800 gap-1">
            {ASPECT_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                onClick={() => onAspectChange(opt.key)}
                title={opt.hint}
                className={`px-2.5 py-1 rounded-lg text-xs transition ${
                  targetAspect === opt.key
                    ? 'bg-zinc-800 text-amber-300 font-bold border border-amber-500/40'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 右侧状态与工具按钮 */}
      <div className="flex items-center gap-2 shrink-0">
        {mode === 'fine' && (
          <button
            onClick={onToggleSafeZones}
            title="显示抖音/小红书平台 UI 避让安全区（导出时自动隐藏）"
            className={`px-2.5 py-1.5 rounded-lg text-xs border transition flex items-center gap-1.5 ${
              showSafeZones
                ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                : 'bg-zinc-800/60 border-zinc-700 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {showSafeZones ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">安全区</span>
          </button>
        )}

        <div
          title={
            health
              ? `FFmpeg ${health.ffmpegVersion} · ${health.encoderSummary || health.preferredEncoder} · 可用编码器: ${health.encoders.join(', ')}`
              : '未检测到本地 3179 视频引擎（若在 GitHub Pages 静态预览，双击本地 start-studio.bat 即可启用视频渲染）'
          }
          className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] border ${
            health?.ok
              ? isHwAccel
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-zinc-800/80 border-zinc-700 text-zinc-300'
              : 'bg-zinc-800/70 border-zinc-700 text-zinc-400'
          }`}
        >
          <Cpu className="w-3.5 h-3.5" />
          <span>{hwBadgeLabel}</span>
        </div>

        <div className="flex items-center rounded-lg overflow-hidden border border-emerald-500/40">
          <button
            onClick={onOpenAgentBridge}
            title="查看桌面 AI 接管配置、口令预设与操作日志"
            className={`px-2.5 py-1.5 text-xs transition flex items-center gap-1.5 ${
              agentControlEnabled
                ? 'bg-emerald-500/15 text-emerald-300 font-semibold hover:bg-emerald-500/25'
                : 'bg-zinc-800/70 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            <span className="hidden md:inline">
              {!agentControlEnabled
                ? '接管已暂停'
                : agentComputeMode === 'desktop_cloud'
                  ? '云端AI接管就绪'
                  : 'API协同接管中'}
            </span>
          </button>
          <button
            onClick={onCopyTakeoverPrompt}
            title="一键复制大模型接管口令（直接粘贴给 GPT / Claude / Antigravity 即可开始接管）"
            className="px-2 py-1.5 bg-amber-400/20 hover:bg-amber-400/35 text-amber-200 text-[11px] font-bold border-l border-emerald-500/30 flex items-center gap-1 transition"
          >
            <Copy className="w-3 h-3" />
            <span>复制接管口令</span>
          </button>
        </div>

        <button
          onClick={onOpenSettings}
          className={`px-2.5 py-1.5 rounded-lg text-xs border transition flex items-center gap-1.5 ${
            configuredModelCount > 0
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 font-semibold'
              : 'bg-zinc-800/70 border-zinc-700 text-zinc-200 hover:bg-zinc-800'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>{configuredModelCount > 0 ? `多模型 (${configuredModelCount}/4)` : '多模型编排'}</span>
        </button>
      </div>
    </header>
  );
};
