import React, { useRef } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layout,
  Loader2,
  Music,
  RefreshCw,
  Rocket,
  Sparkles,
  Trash2,
  Type,
  Wand2,
  ZoomIn,
} from 'lucide-react';
import { SUBTITLE_PRESETS, VISUAL_STYLES } from '../data/presets';
import {
  formatBytes,
  formatDurationSec,
  getMediaDownloadUrl,
  getMediaStreamUrl,
  openFolderInExplorer,
} from '../services/api';
import {
  BrollTrackClip,
  FineCutConfig,
  JobState,
  MediaItem,
  OverlayElementId,
} from '../types/studio';

interface FineCutPanelProps {
  config: FineCutConfig;
  onChange: (patch: Partial<FineCutConfig>) => void;
  media: MediaItem | null;
  brollClips: BrollTrackClip[];
  hasBuiltinDynamicBg: boolean;
  isDirectorBusy: boolean;
  regeneratingBrollId: string | null;
  onRunAiDirector: () => void;
  onRegenerateBroll: (clip: BrollTrackClip) => void;
  onToggleBrollDisplayMode: (clipId: string) => void;
  onFocusBrollOnStage: (clip: BrollTrackClip) => void;
  onDeleteBroll: (clipId: string) => void;
  onUploadBroll: (file: File) => void;
  onUploadBgm: (file: File) => void;
  onSelectOverlay: (id: OverlayElementId) => void;
  activeJob: JobState | null;
  onExportFineCut: () => void;
}

export const FineCutPanel: React.FC<FineCutPanelProps> = ({
  config,
  onChange,
  media,
  brollClips,
  hasBuiltinDynamicBg,
  isDirectorBusy,
  regeneratingBrollId,
  onRunAiDirector,
  onRegenerateBroll,
  onToggleBrollDisplayMode,
  onFocusBrollOnStage,
  onDeleteBroll,
  onUploadBroll,
  onUploadBgm,
  onSelectOverlay,
  activeJob,
  onExportFineCut,
}) => {
  const brollInputRef = useRef<HTMLInputElement>(null);
  const bgmInputRef = useRef<HTMLInputElement>(null);

  const isExporting = activeJob?.status === 'running';
  const results = activeJob?.result?.results || [];
  const selectedClipsCount = (media?.highlights || []).filter((h) => h.selected).length;

  return (
    <aside className="w-[350px] shrink-0 border-l border-zinc-800 bg-zinc-900/60 flex flex-col min-h-0">
      <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
        <div className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-amber-400" />
          <span>多模型 AI 导演 & 精剪包装</span>
        </div>
        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
          V2.0 多轨联动
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        {/* 0. 多模型 AI 总导演自动策划 & 生成 B-roll */}
        <section className="space-y-2.5 p-3 rounded-xl border border-amber-500/40 bg-gradient-to-br from-amber-500/10 via-zinc-950 to-zinc-950">
          <div className="font-bold text-amber-200 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Wand2 className="w-4 h-4 text-amber-400" />
              AI 导演一键结合文案生成精剪
            </span>
          </div>
          <div className="text-[11px] text-zinc-400 leading-snug">
            总导演模型读取逐字稿后，自动配置标题/Hook/关键词，并指挥生图模型批量生成高级感 B-roll 铺入时间轴 V2 轨。
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {VISUAL_STYLES.map((st) => (
              <button
                key={st.id}
                onClick={() => onChange({ visualStyle: st.id })}
                className={`p-2 rounded-lg border text-left transition ${
                  config.visualStyle === st.id
                    ? 'bg-amber-400/15 border-amber-400 text-zinc-100'
                    : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <div className="font-bold text-[11px] flex items-center gap-1">
                  <span
                    style={{ backgroundColor: st.accentHex }}
                    className="w-2 h-2 rounded-full shrink-0"
                  />
                  <span className="truncate">{st.name}</span>
                </div>
                <div className="text-[10px] text-zinc-500 truncate mt-0.5">{st.desc}</div>
              </button>
            ))}
          </div>

          <button
            onClick={onRunAiDirector}
            disabled={!media || isDirectorBusy}
            className="w-full py-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:brightness-105 text-zinc-950 font-black text-xs disabled:opacity-40 flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/20"
          >
            {isDirectorBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{isDirectorBusy ? '多模型协同策划生图中...' : '一键 AI 导演策划并生成 B-roll'}</span>
          </button>
        </section>

        {/* 1. V2 轨道 B-roll 清单与画中画管理 */}
        <section className="space-y-2.5 p-3 rounded-xl border border-zinc-800 bg-zinc-950/50">
          <div className="flex items-center justify-between">
            <span className="font-bold text-zinc-200 flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-sky-400" />
              1. V2 轨 B-roll 素材 ({brollClips.length})
            </span>
            <button
              onClick={() => brollInputRef.current?.click()}
              disabled={!media}
              className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-sky-300 disabled:opacity-40"
            >
              + 上传本地插画
            </button>
            <input
              ref={brollInputRef}
              type="file"
              accept="video/*,image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onUploadBroll(f);
                e.target.value = '';
              }}
            />
          </div>

          {brollClips.length === 0 ? (
            <div className="text-[11px] text-zinc-500 py-2 text-center border border-dashed border-zinc-800 rounded-lg">
              点击上方「一键 AI 导演」自动生成，或手动上传图片/视频到时间轴 V2 轨
            </div>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
              {brollClips.map((br) => (
                <div
                  key={br.id}
                  className="p-2 rounded-lg border border-zinc-800 bg-zinc-900/70 space-y-1.5"
                >
                  <div className="flex items-center gap-2">
                    {br.path && /\.(png|jpe?g|webp)$/i.test(br.path) ? (
                      <img
                        src={getMediaStreamUrl(br.path)}
                        alt={br.label}
                        className="w-12 h-9 rounded object-cover border border-zinc-700 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-9 rounded bg-zinc-800 flex items-center justify-center shrink-0">
                        <Film className="w-4 h-4 text-sky-400" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-zinc-100 truncate">{br.label}</div>
                      <div className="text-[10px] text-zinc-400 flex items-center gap-1.5">
                        <span>{br.start}s - {br.end}s</span>
                        <span className="px-1 rounded bg-zinc-800 text-amber-300">
                          {br.source === 'ai_image' ? 'AI 生图' : br.source === 'info_card' ? '高定卡片' : '本地'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {br.fallbackReason && (
                    <div className="text-[10px] text-zinc-500 truncate" title={br.fallbackReason}>
                      {br.fallbackReason}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-1 pt-0.5 text-[10px]">
                    <button
                      onClick={() => onToggleBrollDisplayMode(br.id)}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-sky-300"
                    >
                      {br.displayMode === 'fullscreen' ? '全屏插画' : '画中画 PiP'}
                    </button>
                    <button
                      onClick={() => onFocusBrollOnStage(br)}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-amber-300"
                    >
                      画布调位置
                    </button>
                    <button
                      onClick={() => onRegenerateBroll(br)}
                      disabled={regeneratingBrollId === br.id}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-emerald-300 flex items-center gap-0.5"
                    >
                      <RefreshCw className={`w-2.5 h-2.5 ${regeneratingBrollId === br.id ? 'animate-spin' : ''}`} />
                      <span>重绘</span>
                    </button>
                    <button
                      onClick={() => onDeleteBroll(br.id)}
                      className="p-1 rounded hover:bg-red-500/20 text-zinc-400 hover:text-red-300"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 2. VideoLingo 动态高定字幕 */}
        <section className="space-y-2.5 p-3 rounded-xl border border-zinc-800 bg-zinc-950/50">
          <div className="flex items-center justify-between">
            <span className="font-bold text-zinc-200 flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-amber-400" />
              2. VideoLingo 动态花字字幕
            </span>
            <button
              onClick={() => onSelectOverlay('subtitle')}
              className="text-[10px] text-amber-300 hover:underline"
            >
              在画布选中调节
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {SUBTITLE_PRESETS.map((p) => {
              const active = config.subtitlePresetId === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => onChange({ subtitlePresetId: p.id })}
                  className={`p-2 rounded-lg border text-center transition ${
                    active
                      ? 'bg-amber-400/15 border-amber-400 text-zinc-100'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                  }`}
                >
                  <div style={{ color: p.primaryColor }} className="text-xs font-black">
                    {p.name}
                  </div>
                  <div style={{ color: p.highlightColor }} className="text-[10px] font-bold mt-0.5">
                    {p.badge}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5 pt-1">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-zinc-300">关键词 1.3× 亮色放大高亮</span>
              <input
                type="checkbox"
                checked={config.enableKeywordBoost}
                onChange={(e) => onChange({ enableKeywordBoost: e.target.checked })}
                className="accent-amber-400 w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-zinc-300">语义单行断句（5～12字防折行）</span>
              <input
                type="checkbox"
                checked={config.enableLineSplit}
                onChange={(e) => onChange({ enableLineSplit: e.target.checked })}
                className="accent-amber-400 w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-zinc-300">同步输出独立 .srt 字幕文件</span>
              <input
                type="checkbox"
                checked={config.exportSrt}
                onChange={(e) => onChange({ exportSrt: e.target.checked })}
                className="accent-amber-400 w-4 h-4"
              />
            </label>
          </div>
        </section>

        {/* 3. HyperFrames 程序化包装 HUD（不预设 IP） */}
        <section className="space-y-2.5 p-3 rounded-xl border border-zinc-800 bg-zinc-950/50">
          <div className="font-bold text-zinc-200 flex items-center gap-1.5">
            <Layout className="w-3.5 h-3.5 text-amber-400" />
            3. HyperFrames 包装与交互图层
          </div>

          <div className="space-y-1.5 pb-2 border-b border-zinc-800/80">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 cursor-pointer text-zinc-200 font-semibold">
                <input
                  type="checkbox"
                  checked={config.showTitle}
                  onChange={(e) => onChange({ showTitle: e.target.checked })}
                  className="accent-amber-400"
                />
                <span>顶部主题大标题</span>
              </label>
              {config.showTitle && (
                <button
                  onClick={() => onSelectOverlay('title')}
                  className="text-[10px] text-amber-300 hover:underline"
                >
                  画布拖拽位置/大小
                </button>
              )}
            </div>
            {config.showTitle && (
              <input
                type="text"
                value={config.titleText}
                onChange={(e) => onChange({ titleText: e.target.value })}
                placeholder="输入常驻主题大标题..."
                className="w-full bg-zinc-900 border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none"
              />
            )}
          </div>

          <div className="space-y-1.5 pb-2 border-b border-zinc-800/80">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 cursor-pointer text-zinc-200 font-semibold">
                <input
                  type="checkbox"
                  checked={config.showHook}
                  onChange={(e) => onChange({ showHook: e.target.checked })}
                  className="accent-amber-400"
                />
                <span>开场 {config.hookDurationSec}s Hook 爆点卡</span>
              </label>
              {config.showHook && (
                <button
                  onClick={() => onSelectOverlay('hook')}
                  className="text-[10px] text-amber-300 hover:underline"
                >
                  画布拖拽位置/大小
                </button>
              )}
            </div>
            {config.showHook && (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={config.hookText}
                  onChange={(e) => onChange({ hookText: e.target.value })}
                  placeholder="输入前3秒钩子标题..."
                  className="flex-1 bg-zinc-900 border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none"
                />
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={config.hookDurationSec}
                  onChange={(e) => onChange({ hookDurationSec: Number(e.target.value) })}
                  className="w-14 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-center text-zinc-100"
                />
              </div>
            )}
          </div>

          <div className="space-y-1.5 pb-2 border-b border-zinc-800/80">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 cursor-pointer text-zinc-200 font-semibold">
                <input
                  type="checkbox"
                  checked={config.showProgressBar}
                  onChange={(e) => onChange({ showProgressBar: e.target.checked })}
                  className="accent-amber-400"
                />
                <span>底部动态进度条</span>
              </label>
              {config.showProgressBar && (
                <button
                  onClick={() => onSelectOverlay('progressBar')}
                  className="text-[10px] text-amber-300 hover:underline"
                >
                  画布拖拽位置/宽厚
                </button>
              )}
            </div>
            {config.showProgressBar && (
              <div className="flex gap-1.5">
                <button
                  onClick={() => onChange({ progressStyle: 'minimal' })}
                  className={`flex-1 py-1 rounded-lg border text-[11px] ${
                    config.progressStyle === 'minimal'
                      ? 'bg-amber-400/15 border-amber-400 text-amber-200 font-bold'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                  }`}
                >
                  极简流光条
                </button>
                <button
                  onClick={() => onChange({ progressStyle: 'chapters' })}
                  className={`flex-1 py-1 rounded-lg border text-[11px] ${
                    config.progressStyle === 'chapters'
                      ? 'bg-amber-400/15 border-amber-400 text-amber-200 font-bold'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                  }`}
                >
                  {config.chapterCount}段章节条
                </button>
              </div>
            )}
          </div>

          {/* 严格不预设 IP 胶囊标文字 */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 cursor-pointer text-zinc-200 font-semibold">
                <input
                  type="checkbox"
                  checked={config.showIpBadge}
                  onChange={(e) => onChange({ showIpBadge: e.target.checked })}
                  className="accent-amber-400"
                />
                <span>添加 IP 胶囊标（默认不开启）</span>
              </label>
              {config.showIpBadge && (
                <button
                  onClick={() => onSelectOverlay('ipBadge')}
                  className="text-[10px] text-amber-300 hover:underline"
                >
                  画布拖拽位置/大小
                </button>
              )}
            </div>
            {config.showIpBadge && (
              <input
                type="text"
                value={config.ipBadgeText}
                onChange={(e) => onChange({ ipBadgeText: e.target.value })}
                placeholder="每次按需自行填写 IP 名称（不预设）..."
                className="w-full bg-zinc-900 border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none"
              />
            )}
          </div>
        </section>

        {/* 4. 重构图、推拉与 BGM 自动闪避 */}
        <section className="space-y-2.5 p-3 rounded-xl border border-zinc-800 bg-zinc-950/50">
          <div className="font-bold text-zinc-200 flex items-center gap-1.5">
            <ZoomIn className="w-3.5 h-3.5 text-amber-400" />
            4. 三层夹心底纹、推拉与 BGM
          </div>

          <select
            value={config.bgMode}
            onChange={(e) => onChange({ bgMode: e.target.value as FineCutConfig['bgMode'] })}
            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
          >
            <option value="auto-dynamic">
              {hasBuiltinDynamicBg ? '内置流动暗黑背景（背景素材1.mp4）' : '流动暗黑背景（回退高斯模糊）'}
            </option>
            <option value="blur">原片高斯模糊延伸铺底</option>
            <option value="solid">纯黑极简底色</option>
          </select>

          <label className="flex items-center justify-between cursor-pointer pt-0.5">
            <span className="text-zinc-300">AutoBroll 呼吸感景别推拉 ({Math.round(config.zoomStrength * 100)}%)</span>
            <input
              type="checkbox"
              checked={config.enableAutoZoom}
              onChange={(e) => onChange({ enableAutoZoom: e.target.checked })}
              className="accent-amber-400 w-4 h-4"
            />
          </label>

          <div className="pt-1.5 border-t border-zinc-800/80 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-zinc-300 flex items-center gap-1">
                <Music className="w-3 h-3 text-purple-400" /> A1 轨 BGM 混音
              </span>
              {config.bgmPath && (
                <button
                  onClick={() => onChange({ bgmPath: null, bgmName: null })}
                  className="text-[10px] text-red-400 hover:underline"
                >
                  清除
                </button>
              )}
            </div>
            <button
              onClick={() => bgmInputRef.current?.click()}
              className="w-full py-1.5 rounded-lg border border-dashed border-zinc-700 hover:border-amber-400 text-zinc-300 text-[11px] truncate px-2"
            >
              {config.bgmName ? `已挂载 BGM：${config.bgmName}` : '+ 上传本地 BGM 音乐 (.mp3/.wav/.m4a)'}
            </button>
            <input
              ref={bgmInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.m4a"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onUploadBgm(f);
                e.target.value = '';
              }}
            />
            {config.bgmPath && (
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-zinc-300">人声开口自动压低 BGM (sidechain)</span>
                <input
                  type="checkbox"
                  checked={config.bgmDucking}
                  onChange={(e) => onChange({ bgmDucking: e.target.checked })}
                  className="accent-amber-400 w-4 h-4"
                />
              </label>
            )}
          </div>
        </section>

        {/* 5. 输出目录与进度 */}
        <section className="space-y-2 p-3 rounded-xl border border-zinc-800 bg-zinc-950/50">
          <div className="font-bold text-zinc-200">5. 输出目录</div>
          <input
            type="text"
            value={config.outputDir}
            onChange={(e) => onChange({ outputDir: e.target.value })}
            placeholder="默认: <源视频目录>/AI 精剪"
            className="w-full bg-zinc-900 border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none"
          />
        </section>

        {activeJob && (
          <section className="p-3 rounded-xl border border-zinc-800 bg-zinc-950 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-zinc-100 flex items-center gap-1.5">
                {activeJob.status === 'running' && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />}
                {activeJob.status === 'done' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                <span>{activeJob.status === 'running' ? '多轨正在渲染' : activeJob.status === 'done' ? '精剪完成' : '合成失败'}</span>
              </span>
              <span className="font-mono text-amber-300">{activeJob.progress}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
              <div
                style={{ width: `${activeJob.progress}%` }}
                className="h-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all"
              />
            </div>
            <div className="text-[11px] text-zinc-400">{activeJob.message}</div>

            {results.length > 0 && (
              <div className="pt-2 border-t border-zinc-800 space-y-1.5">
                {results.map((r: any) => (
                  <div key={r.id} className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 space-y-1">
                    <div className="font-semibold text-zinc-100 truncate">{r.title}</div>
                    <div className="text-[10px] text-amber-300">
                      {r.width}×{r.height} · {formatDurationSec(r.duration)} · {formatBytes(r.sizeBytes)}
                    </div>
                    <div className="flex items-center gap-3 pt-0.5">
                      <a
                        href={getMediaDownloadUrl(r.outputPath)}
                        className="text-[10px] text-sky-300 hover:underline flex items-center gap-0.5"
                      >
                        <Download className="w-3 h-3" /> 下载 MP4
                      </a>
                      {r.srtOutputPath && (
                        <a
                          href={getMediaDownloadUrl(r.srtOutputPath)}
                          className="text-[10px] text-emerald-300 hover:underline flex items-center gap-0.5"
                        >
                          <Download className="w-3 h-3" /> 下载 SRT
                        </a>
                      )}
                      <button
                        onClick={() => openFolderInExplorer(r.outputPath)}
                        className="text-[10px] text-zinc-300 hover:text-amber-300 flex items-center gap-0.5"
                      >
                        <FolderOpen className="w-3 h-3" /> 定位
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      <div className="p-3 border-t border-zinc-800 bg-zinc-950/90 shrink-0">
        <button
          onClick={onExportFineCut}
          disabled={!media || isExporting}
          className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:brightness-105 text-zinc-950 font-black text-xs disabled:opacity-40 flex items-center justify-center gap-1.5 shadow-lg shadow-amber-500/20"
        >
          {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />}
          <span>
            {selectedClipsCount > 0
              ? `合成并导出已选 ${selectedClipsCount} 条高光切片`
              : '编译多轨时间轴并渲染导出'}
          </span>
        </button>
      </div>
    </aside>
  );
};
