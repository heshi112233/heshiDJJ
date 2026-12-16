import React from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  FolderOpen,
  Loader2,
  PlayCircle,
  Rocket,
  Scissors,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { formatBytes, formatDurationSec, getMediaDownloadUrl, openFolderInExplorer } from '../services/api';
import { JobState, MediaItem, RoughCutConfig } from '../types/studio';

interface RoughCutPanelProps {
  config: RoughCutConfig;
  onChange: (patch: Partial<RoughCutConfig>) => void;
  mediaList: MediaItem[];
  isAnalyzing: boolean;
  activeJob: JobState | null;
  onAnalyzeAll: () => void;
  onExportTrial: () => void;
  onExportBatch: () => void;
}

export const RoughCutPanel: React.FC<RoughCutPanelProps> = ({
  config,
  onChange,
  mediaList,
  isAnalyzing,
  activeJob,
  onAnalyzeAll,
  onExportTrial,
  onExportBatch,
}) => {
  const validItems = mediaList.filter((m) => !m.skip);
  const isExporting = activeJob?.status === 'running';
  const results = activeJob?.result?.results || [];
  const failures = activeJob?.result?.failures || [];

  return (
    <aside className="w-[340px] shrink-0 border-l border-zinc-800 bg-zinc-900/60 flex flex-col min-h-0">
      <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
        <div className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
          <Scissors className="w-4 h-4 text-amber-400" />
          <span>内置批量粗剪工作流</span>
        </div>
        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
          /short-video-rough-cut
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        {/* 1. 粗剪深度偏好 */}
        <section className="space-y-2">
          <div className="font-bold text-zinc-200">1. 粗剪深度偏好</div>
          <div className="grid grid-cols-1 gap-1.5">
            <button
              onClick={() => onChange({ depthMode: 'silence_and_ng' })}
              className={`p-2.5 rounded-xl border text-left transition ${
                config.depthMode === 'silence_and_ng'
                  ? 'bg-amber-400/10 border-amber-400 text-zinc-100'
                  : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:border-zinc-700'
              }`}
            >
              <div className="font-bold flex items-center justify-between">
                <span>去气口 + 清理口误与 NG 重拍</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-400 text-zinc-950">推荐</span>
              </div>
              <div className="text-[11px] text-zinc-400 mt-1">
                压缩停顿、裁首尾静音，并删去场记报号与卡壳重拍旧条
              </div>
            </button>
            <button
              onClick={() => onChange({ depthMode: 'silence_only' })}
              className={`p-2.5 rounded-xl border text-left transition ${
                config.depthMode === 'silence_only'
                  ? 'bg-amber-400/10 border-amber-400 text-zinc-100'
                  : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:border-zinc-700'
              }`}
            >
              <div className="font-bold">仅去气口与首尾静音</div>
              <div className="text-[11px] text-zinc-400 mt-1">
                只做机械呼吸间隔压缩，完整保留全部语句供后续挑条
              </div>
            </button>
          </div>
        </section>

        {/* 2. 气口检测参数 */}
        <section className="space-y-2.5 p-3 rounded-xl border border-zinc-800 bg-zinc-950/50">
          <div className="font-bold text-zinc-200 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-amber-400" />
            <span>2. 波形去气口参数</span>
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
              <span>静音判定阈值</span>
              <span className="text-amber-300 font-mono">{config.noiseDb} dB</span>
            </div>
            <input
              type="range"
              min={-50}
              max={-18}
              step={1}
              value={config.noiseDb}
              onChange={(e) => onChange({ noiseDb: Number(e.target.value) })}
              className="w-full accent-amber-400"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
              <span>触发裁剪的最短停顿</span>
              <span className="text-amber-300 font-mono">{config.minSilenceSec.toFixed(2)}s</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1.2}
              step={0.05}
              value={config.minSilenceSec}
              onChange={(e) => onChange({ minSilenceSec: Number(e.target.value) })}
              className="w-full accent-amber-400"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
              <span>保留自然呼吸间隔（默认 0.25s）</span>
              <span className="text-amber-300 font-mono">{config.keepGapSec.toFixed(2)}s</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.45}
              step={0.05}
              value={config.keepGapSec}
              onChange={(e) => onChange({ keepGapSec: Number(e.target.value) })}
              className="w-full accent-amber-400"
            />
          </div>

          <label className="flex items-center justify-between pt-1 cursor-pointer">
            <span className="text-zinc-300">自动裁掉片头与片尾纯静音</span>
            <input
              type="checkbox"
              checked={config.trimEdges}
              onChange={(e) => onChange({ trimEdges: e.target.checked })}
              className="accent-amber-400 w-4 h-4"
            />
          </label>
        </section>

        {/* 3. 先剪完 -> 后降噪 -> 再平滑 */}
        <section className="space-y-2.5 p-3 rounded-xl border border-zinc-800 bg-zinc-950/50">
          <div className="font-bold text-zinc-200 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>3. 人声净化与切口防爆音</span>
          </div>
          <div className="text-[11px] text-zinc-500 leading-snug">
            严格执行「先剪完 → 后降噪 → 再平滑」铁律，确保所有切碎片段 100% 覆盖不爆音。
          </div>

          <div className="grid grid-cols-4 gap-1">
            {[
              { key: 'off', label: '关闭' },
              { key: 'light', label: '轻度' },
              { key: 'medium', label: '标准' },
              { key: 'strong', label: '强力' },
            ].map((opt) => (
              <button
                key={opt.key}
                onClick={() => onChange({ denoiseStrength: opt.key as RoughCutConfig['denoiseStrength'] })}
                className={`py-1.5 rounded-lg text-[11px] border transition ${
                  config.denoiseStrength === opt.key
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 font-bold'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="flex items-center justify-between pt-1 cursor-pointer">
            <span className="text-zinc-300">切口极短交叉平滑防咔哒爆音</span>
            <input
              type="checkbox"
              checked={config.audioSmooth}
              onChange={(e) => onChange({ audioSmooth: e.target.checked })}
              className="accent-amber-400 w-4 h-4"
            />
          </label>
        </section>

        {/* 4. 导出设置 */}
        <section className="space-y-2 p-3 rounded-xl border border-zinc-800 bg-zinc-950/50">
          <div className="font-bold text-zinc-200">4. 输出目录与导出规格</div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">
              输出目录（留空则自动建在源目录「AI 粗剪」子文件夹）
            </label>
            <input
              type="text"
              value={config.outputDir}
              onChange={(e) => onChange({ outputDir: e.target.value })}
              placeholder="默认: <源视频目录>/AI 粗剪"
              className="w-full bg-zinc-900 border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">分辨率</label>
              <select
                value={config.resolutionCap}
                onChange={(e) => onChange({ resolutionCap: e.target.value as 'original' | '1080p' })}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-zinc-200"
              >
                <option value="original">贴合原片画幅</option>
                <option value="1080p">压至 1080p</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">分批并发数</label>
              <select
                value={config.batchSize}
                onChange={(e) => onChange({ batchSize: Number(e.target.value) })}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-zinc-200"
              >
                <option value={1}>每批 1 条（最稳）</option>
                <option value={2}>每批 2 条（推荐）</option>
                <option value={3}>每批 3 条（高速）</option>
              </select>
            </div>
          </div>
        </section>

        {/* 任务执行进度与交付对照表 */}
        {activeJob && (
          <section className="p-3 rounded-xl border border-zinc-800 bg-zinc-950 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-zinc-100 flex items-center gap-1.5">
                {activeJob.status === 'running' && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />}
                {activeJob.status === 'done' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                <span>{activeJob.status === 'running' ? '正在执行导出' : activeJob.status === 'done' ? '落盘校验完成' : '导出异常'}</span>
              </span>
              <span className="font-mono text-amber-300">{activeJob.progress}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
              <div
                style={{ width: `${activeJob.progress}%` }}
                className={`h-full transition-all ${
                  activeJob.status === 'error' ? 'bg-red-500' : 'bg-gradient-to-r from-amber-400 to-orange-500'
                }`}
              />
            </div>
            <div className="text-[11px] text-zinc-400 leading-snug">{activeJob.message}</div>

            {results.length > 0 && (
              <div className="pt-2 border-t border-zinc-800 space-y-1.5 max-h-48 overflow-y-auto">
                <div className="text-[11px] font-bold text-emerald-300">交付对照表 ({results.length} 条)</div>
                {results.map((r: any) => (
                  <div key={r.id} className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-100 truncate">{r.fileName}</span>
                      <span className="text-[10px] text-zinc-400 shrink-0">{formatBytes(r.sizeBytes)}</span>
                    </div>
                    <div className="text-[10px] text-amber-300">
                      {formatDurationSec(r.originalDuration)} → {formatDurationSec(r.outputDuration)}（精简 {r.savedDuration}s）
                    </div>
                    <div className="flex items-center gap-2 pt-0.5">
                      <a
                        href={getMediaDownloadUrl(r.outputPath)}
                        className="text-[10px] text-sky-300 hover:underline flex items-center gap-0.5"
                      >
                        <Download className="w-3 h-3" /> 下载
                      </a>
                      <button
                        onClick={() => openFolderInExplorer(r.outputPath)}
                        className="text-[10px] text-zinc-300 hover:text-amber-300 flex items-center gap-0.5"
                      >
                        <FolderOpen className="w-3 h-3" /> 定位文件
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {failures.length > 0 && (
              <div className="text-[11px] text-red-400 pt-1">
                失败 {failures.length} 条：{failures[0]?.error}
              </div>
            )}
          </section>
        )}
      </div>

      {/* 底部三步动作按钮 */}
      <div className="p-3 border-t border-zinc-800 bg-zinc-950/90 space-y-2 shrink-0">
        <button
          onClick={onAnalyzeAll}
          disabled={!validItems.length || isAnalyzing || isExporting}
          className="w-full py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-bold text-xs border border-zinc-700 disabled:opacity-40 flex items-center justify-center gap-1.5"
        >
          {isAnalyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-amber-400" />}
          <span>一键分析全部素材气口 ({validItems.length}条)</span>
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={onExportTrial}
            disabled={!validItems.length || isExporting}
            title="先挑最短的一条试导验收，完成规格校验"
            className="py-2 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 font-bold text-xs disabled:opacity-40 flex items-center justify-center gap-1"
          >
            <PlayCircle className="w-3.5 h-3.5" />
            <span>首条试导验收</span>
          </button>

          <button
            onClick={onExportBatch}
            disabled={!validItems.length || isExporting}
            className="py-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:brightness-105 text-zinc-950 font-bold text-xs disabled:opacity-40 flex items-center justify-center gap-1 shadow-lg shadow-amber-500/20"
          >
            <Rocket className="w-3.5 h-3.5" />
            <span>全量分批导出</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
