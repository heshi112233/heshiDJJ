import React, { useRef, useState } from 'react';
import {
  ArrowRightCircle,
  CheckCircle2,
  FolderSearch,
  Layers,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { GITHUB_FINECUT_PRESETS, GitHubWorkflowPreset } from '../data/presets';
import { formatBytes, formatDurationSec } from '../services/api';
import { MediaItem, WorkflowMode } from '../types/studio';

interface LeftMediaPanelProps {
  mode: WorkflowMode;
  mediaList: MediaItem[];
  activeId: string | null;
  skippedHiddenCount: number;
  isScanning: boolean;
  onScanPath: (dirPath: string) => void;
  onUploadVideos: (files: File[]) => void;
  onSelectMedia: (id: string) => void;
  onToggleSkip: (id: string) => void;
  onRemoveMedia: (id: string) => void;
  onSendToFineCut: (item: MediaItem) => void;
  onApplyFinePreset: (preset: GitHubWorkflowPreset) => void;
}

export const LeftMediaPanel: React.FC<LeftMediaPanelProps> = ({
  mode,
  mediaList,
  activeId,
  skippedHiddenCount,
  isScanning,
  onScanPath,
  onUploadVideos,
  onSelectMedia,
  onToggleSkip,
  onRemoveMedia,
  onSendToFineCut,
  onApplyFinePreset,
}) => {
  const [dirInput, setDirInput] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) onUploadVideos(files);
  };

  return (
    <aside className="w-[300px] shrink-0 border-r border-zinc-800 bg-zinc-900/60 flex flex-col min-h-0">
      {/* 文件夹路径扫描 */}
      <div className="p-3 border-b border-zinc-800 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
            <Video className="w-3.5 h-3.5 text-amber-400" />
            素材导入与队列 ({mediaList.length})
          </span>
          {skippedHiddenCount > 0 && (
            <span
              title="已自动过滤 macOS ._* / .DS_Store / Thumbs.db 等隐藏文件"
              className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400"
            >
              已过滤 {skippedHiddenCount} 个隐藏文件
            </span>
          )}
        </div>

        <div className="flex gap-1.5">
          <input
            type="text"
            value={dirInput}
            onChange={(e) => setDirInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && dirInput.trim()) onScanPath(dirInput.trim());
            }}
            placeholder="粘贴本地文件夹或视频路径..."
            className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            onClick={() => dirInput.trim() && onScanPath(dirInput.trim())}
            disabled={isScanning || !dirInput.trim()}
            title="扫描指定路径（自动过滤 ._*）"
            className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold border border-zinc-700 disabled:opacity-40 flex items-center gap-1 shrink-0"
          >
            {isScanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderSearch className="w-3.5 h-3.5 text-amber-400" />}
            <span>扫描</span>
          </button>
        </div>

        {/* 拖拽上传区 */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`cursor-pointer rounded-xl border border-dashed p-2.5 text-center transition ${
            dragOver
              ? 'border-amber-400 bg-amber-400/10'
              : 'border-zinc-700 bg-zinc-950/60 hover:border-zinc-500'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="video/*,.mp4,.mov,.mkv,.m4v"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              if (files.length > 0) onUploadVideos(files);
              e.target.value = '';
            }}
          />
          <div className="flex items-center justify-center gap-1.5 text-xs text-zinc-300">
            <Upload className="w-3.5 h-3.5 text-amber-400" />
            <span>拖拽或点击导入多条视频 (.mp4/.mov)</span>
          </div>
        </div>
      </div>

      {/* 素材列表 */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2 min-h-0">
        {mediaList.length === 0 ? (
          <div className="text-center py-8 px-3 text-zinc-500 text-xs leading-relaxed">
            支持单条或整文件夹实拍口播导入。<br />
            导入后将自动探测分辨率、帧率与音轨，并过滤系统隐藏文件。
          </div>
        ) : (
          mediaList.map((item) => {
            const isActive = item.id === activeId;
            const labelName = item.displayName || item.name;
            return (
              <div
                key={item.id}
                onClick={() => onSelectMedia(item.id)}
                className={`group rounded-xl border p-2.5 cursor-pointer transition ${
                  isActive
                    ? 'bg-amber-400/10 border-amber-400/60 shadow-sm'
                    : 'bg-zinc-950/60 border-zinc-800/90 hover:border-zinc-700'
                } ${item.skip ? 'opacity-50' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-zinc-100 truncate" title={labelName}>
                      {labelName}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                      <span>{item.width}×{item.height}</span>
                      <span>{item.fps}fps</span>
                      <span>{formatDurationSec(item.duration)}</span>
                      <span>{formatBytes(item.sizeBytes)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {mode === 'rough' && (
                      <input
                        type="checkbox"
                        checked={!item.skip}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => onToggleSkip(item.id)}
                        title={item.skip ? '已勾选跳过，点击重新加入粗剪' : '参与批量粗剪'}
                        className="accent-amber-400 w-3.5 h-3.5 cursor-pointer"
                      />
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveMedia(item.id);
                      }}
                      title="从工作台移除"
                      className="p-1 rounded text-zinc-500 hover:text-red-400 opacity-0 group-hover:opacity-100 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* 状态栏 */}
                <div className="mt-2 flex items-center justify-between gap-1.5 text-[11px]">
                  {item.status === 'pending' && (
                    <span className="text-zinc-500">待分析</span>
                  )}
                  {item.status === 'analyzed' && (
                    <span className="text-amber-300">
                      预计粗剪后 {formatDurationSec(item.estimatedDuration || item.duration)}（省 {formatDurationSec(item.savedDuration || 0)}）
                    </span>
                  )}
                  {item.status === 'exporting' && (
                    <span className="text-sky-300 flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" /> 渲染中...
                    </span>
                  )}
                  {item.status === 'done' && (
                    <span className="text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      已导 {formatDurationSec(item.roughOutputDuration || item.estimatedDuration || item.duration)}
                    </span>
                  )}
                  {item.status === 'error' && (
                    <span className="text-red-400 truncate" title={item.errorMessage}>
                      {item.errorMessage || '失败'}
                    </span>
                  )}

                  {item.roughOutputPath && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onSendToFineCut(item);
                      }}
                      className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-semibold flex items-center gap-1 shrink-0"
                    >
                      <span>送入精剪</span>
                      <ArrowRightCircle className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 精剪模式底部：复刻 GitHub 高星精剪流一键套用 */}
      {mode === 'fine' && (
        <div className="p-3 border-t border-zinc-800 bg-zinc-950/70 space-y-2 shrink-0">
          <div className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-amber-400" />
            GitHub 高星精剪工作流预设
          </div>
          <div className="space-y-1.5 max-h-[190px] overflow-y-auto pr-0.5">
            {GITHUB_FINECUT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                onClick={() => onApplyFinePreset(preset)}
                className="w-full text-left p-2 rounded-lg border border-zinc-800 bg-zinc-900/70 hover:border-amber-400/60 hover:bg-amber-400/5 transition"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-zinc-100 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-amber-400" />
                    {preset.name}
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-amber-300">
                    {preset.repoRef}
                  </span>
                </div>
                <div className="text-[10px] text-zinc-400 mt-1 leading-snug">{preset.desc}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
};
