import React, { useRef } from 'react';
import {
  FileText,
  Flame,
  Loader2,
  Mic,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { formatDurationSec } from '../services/api';
import { HighlightClip, MediaItem, TranscriptSegment, WorkflowMode } from '../types/studio';

interface TranscriptEditorProps {
  mode: WorkflowMode;
  media: MediaItem | null;
  highlightWords: string[];
  isBusy: boolean;
  onTranscribe: () => void;
  onImportSrt: (srtText: string) => void;
  onLoadDemoTranscript: () => void;
  onDetectNg: () => void;
  onToggleNg: (segId: string) => void;
  onUpdateSegmentText: (segId: string, text: string) => void;
  onAnalyzeHighlights: () => void;
  onToggleHighlightSelect: (clipId: string) => void;
  onAutoKeywords: () => void;
  onUpdateHighlightWords: (words: string[]) => void;
}

export const TranscriptEditor: React.FC<TranscriptEditorProps> = ({
  mode,
  media,
  highlightWords,
  isBusy,
  onTranscribe,
  onImportSrt,
  onLoadDemoTranscript,
  onDetectNg,
  onToggleNg,
  onUpdateSegmentText,
  onAnalyzeHighlights,
  onToggleHighlightSelect,
  onAutoKeywords,
  onUpdateHighlightWords,
}) => {
  const srtInputRef = useRef<HTMLInputElement>(null);
  const segments: TranscriptSegment[] = media?.transcript || [];
  const highlights: HighlightClip[] = media?.highlights || [];

  const handleSrtFile = async (file: File) => {
    const text = await file.text();
    onImportSrt(text);
  };

  return (
    <div className="h-full rounded-xl border border-zinc-800 bg-zinc-950/90 flex flex-col overflow-hidden">
      {/* 工具栏 */}
      <div className="px-3 py-1.5 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 bg-zinc-900/60 shrink-0">
        <div className="flex items-center gap-1.5 text-xs">
          <button
            onClick={onTranscribe}
            disabled={!media || isBusy}
            className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1 disabled:opacity-40"
          >
            {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Mic className="w-3 h-3 text-amber-400" />}
            <span>Whisper 转写</span>
          </button>

          <button
            onClick={() => srtInputRef.current?.click()}
            disabled={!media}
            className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1 disabled:opacity-40"
          >
            <FileText className="w-3 h-3 text-sky-400" />
            <span>导入 .srt</span>
          </button>
          <input
            ref={srtInputRef}
            type="file"
            accept=".srt,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleSrtFile(f);
              e.target.value = '';
            }}
          />

          <button
            onClick={onLoadDemoTranscript}
            disabled={!media}
            className="px-2 py-1 rounded bg-zinc-800/70 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 text-[11px] disabled:opacity-40"
          >
            生成示例逐字稿
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          {mode === 'rough' ? (
            <button
              onClick={onDetectNg}
              disabled={!segments.length || isBusy}
              className="px-2.5 py-1 rounded bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-200 font-semibold flex items-center gap-1 disabled:opacity-40"
            >
              <Trash2 className="w-3 h-3" />
              <span>AI / 规则标红口误 NG</span>
            </button>
          ) : (
            <>
              <button
                onClick={onAutoKeywords}
                disabled={!segments.length || isBusy}
                className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 flex items-center gap-1 disabled:opacity-40"
              >
                <Wand2 className="w-3 h-3" />
                <span>提取 1.3× 高亮词</span>
              </button>
              <button
                onClick={onAnalyzeHighlights}
                disabled={!media || isBusy}
                className="px-2.5 py-1 rounded bg-gradient-to-r from-amber-400 to-orange-500 text-zinc-950 font-bold flex items-center gap-1 disabled:opacity-40"
              >
                <Flame className="w-3 h-3" />
                <span>AutoClip 高光评分</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* 主体内容区 */}
      <div className="flex-1 min-h-0 flex divide-x divide-zinc-800">
        {/* 左侧：逐字稿与台词编辑 */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {segments.length === 0 ? (
            <div className="h-full flex items-center justify-center text-zinc-500 text-xs text-center px-4">
              {media
                ? '暂无逐字稿：点击上方「导入 .srt」「Whisper 转写」或「生成示例逐字稿」即可开始审修口误或烧录高定字幕。'
                : '请先导入一条视频素材。'}
            </div>
          ) : (
            segments.map((seg) => (
              <div
                key={seg.id}
                className={`flex items-center gap-2 px-2 py-1 rounded-lg border text-xs transition ${
                  seg.isNg
                    ? 'bg-red-500/10 border-red-500/40 text-red-300'
                    : 'bg-zinc-900/60 border-zinc-800/90 text-zinc-200'
                }`}
              >
                <span className="font-mono text-[10px] text-zinc-500 w-24 shrink-0">
                  {formatDurationSec(seg.start)}-{formatDurationSec(seg.end)}
                </span>

                {mode === 'rough' ? (
                  <>
                    <span className={`flex-1 truncate ${seg.isNg ? 'line-through opacity-75' : ''}`}>
                      {seg.text}
                    </span>
                    {seg.ngReason && seg.isNg && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 shrink-0 hidden md:inline">
                        {seg.ngReason}
                      </span>
                    )}
                    <button
                      onClick={() => onToggleNg(seg.id)}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold shrink-0 ${
                        seg.isNg
                          ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                          : 'bg-zinc-800 text-zinc-300 hover:bg-red-500/25 hover:text-red-200'
                      }`}
                    >
                      {seg.isNg ? '恢复保留' : '标记删除'}
                    </button>
                  </>
                ) : (
                  <input
                    type="text"
                    value={seg.text}
                    onChange={(e) => onUpdateSegmentText(seg.id, e.target.value)}
                    className="flex-1 bg-transparent focus:bg-zinc-950 rounded px-1.5 py-0.5 text-zinc-100 focus:outline-none focus:ring-1 focus:ring-amber-400"
                  />
                )}
              </div>
            ))
          )}
        </div>

        {/* 精剪模式右侧：高亮关键词 + AutoClip 高光切片面板 */}
        {mode === 'fine' && (
          <div className="w-[330px] shrink-0 overflow-y-auto p-2.5 space-y-2.5 bg-zinc-900/30">
            <div>
              <div className="text-[11px] font-bold text-zinc-300 mb-1 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-amber-400" />
                关键词 1.3× 放大高亮（逗号分隔）
              </div>
              <input
                type="text"
                value={highlightWords.join(', ')}
                onChange={(e) =>
                  onUpdateHighlightWords(
                    e.target.value
                      .split(/[,，\s]+/)
                      .map((w) => w.trim())
                      .filter(Boolean)
                  )
                }
                placeholder="如：核心, 300万, 85%, 自动化"
                className="w-full bg-zinc-950 border border-zinc-800 focus:border-amber-400 rounded-lg px-2 py-1 text-xs text-zinc-100 focus:outline-none"
              />
            </div>

            <div>
              <div className="text-[11px] font-bold text-zinc-300 mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <Flame className="w-3 h-3 text-orange-400" />
                  AutoClip 高光切片（勾选批量导出）
                </span>
                {highlights.length > 0 && (
                  <span className="text-[10px] text-amber-300">
                    已选 {highlights.filter((h) => h.selected).length} 条
                  </span>
                )}
              </div>

              {highlights.length === 0 ? (
                <div className="text-[11px] text-zinc-500 py-3 text-center border border-dashed border-zinc-800 rounded-lg">
                  点击右上角「AutoClip 高光评分」自动切出爆款切片（未勾选则导出整片）
                </div>
              ) : (
                <div className="space-y-1.5">
                  {highlights.map((clip) => (
                    <label
                      key={clip.id}
                      className={`block p-2 rounded-lg border cursor-pointer transition ${
                        clip.selected
                          ? 'bg-amber-400/10 border-amber-400/60'
                          : 'bg-zinc-950/70 border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={Boolean(clip.selected)}
                            onChange={() => onToggleHighlightSelect(clip.id)}
                            className="accent-amber-400"
                          />
                          <span className="text-xs font-bold text-zinc-100 truncate">{clip.title}</span>
                        </div>
                        <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 font-black text-[10px] shrink-0">
                          {clip.score}分
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-400 mt-0.5 flex items-center justify-between">
                        <span>{formatDurationSec(clip.start)} - {formatDurationSec(clip.end)}</span>
                        <span>Hook: {clip.hookScore} · 密度: {clip.densityScore}</span>
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
