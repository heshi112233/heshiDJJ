import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  Eye,
  EyeOff,
  Film,
  Gauge,
  Image as ImageIcon,
  Lock,
  Magnet,
  Maximize2,
  Music,
  Redo2,
  Scissors,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatDurationSec, getMediaStreamUrl } from '../services/api';
import {
  MediaItem,
  SelectedTimelineEntity,
  TimelineState,
  TranscriptSegment,
} from '../types/studio';

interface TimelineWorkspaceProps {
  media: MediaItem | null;
  timeline: TimelineState;
  timelineTime: number;
  totalTimelineDuration: number;
  selectedEntity: SelectedTimelineEntity;
  canUndo: boolean;
  canRedo: boolean;
  bgmName: string | null;
  onSeekTimeline: (t: number) => void;
  onSelectEntity: (ent: SelectedTimelineEntity) => void;
  onSplitAtPlayhead: () => void;
  onTrimSideAtPlayhead: (side: 'left' | 'right') => void;
  onDeleteSelected: () => void;
  onChangeVideoClipSpeed: (clipId: string, speed: number) => void;
  onToggleTrackControl: (track: 't1' | 'v2' | 'v1' | 'a1', field: 'locked' | 'hidden' | 'muted') => void;
  onUpdateBrollTiming: (brollId: string, start: number, end: number) => void;
  onUpdateSubtitleTiming: (segId: string, start: number, end: number) => void;
  onUpdateBgmOffset: (offsetSec: number) => void;
  onUndo: () => void;
  onRedo: () => void;
}

export const TimelineWorkspace: React.FC<TimelineWorkspaceProps> = ({
  media,
  timeline,
  timelineTime,
  totalTimelineDuration,
  selectedEntity,
  canUndo,
  canRedo,
  bgmName,
  onSeekTimeline,
  onSelectEntity,
  onSplitAtPlayhead,
  onTrimSideAtPlayhead,
  onDeleteSelected,
  onChangeVideoClipSpeed,
  onToggleTrackControl,
  onUpdateBrollTiming,
  onUpdateSubtitleTiming,
  onUpdateBgmOffset,
  onUndo,
  onRedo,
}) => {
  const [pxPerSec, setPxPerSec] = useState(44);
  const [magnetOn, setMagnetOn] = useState(true);
  const tracksScrollRef = useRef<HTMLDivElement>(null);

  const safeTotal = Math.max(5, totalTimelineDuration || media?.duration || 10);
  const trackWidthPx = Math.max(720, Math.ceil((safeTotal + 2) * pxPerSec));

  // 计算 V1 每个保留片段在时间轴上的起始与结束累计时间
  const laidOutV1 = useMemo(() => {
    let cursor = 0;
    return timeline.videoClips
      .filter((c) => !c.deleted)
      .map((c) => {
        const dur = Math.max(0.08, (c.sourceEnd - c.sourceStart) / (c.speed || 1));
        const tlStart = cursor;
        const tlEnd = cursor + dur;
        cursor = tlEnd;
        return { ...c, tlStart, tlEnd, tlDur: dur };
      });
  }, [timeline.videoClips]);

  const selectedV1Clip = useMemo(() => {
    if (selectedEntity?.track === 'v1') {
      return laidOutV1.find((c) => c.id === selectedEntity.id) || null;
    }
    // 未显式选中 V1 时，若播放头落在某段内，变速操作也可直接作用于当前段
    return laidOutV1.find((c) => timelineTime >= c.tlStart && timelineTime <= c.tlEnd) || laidOutV1[0] || null;
  }, [selectedEntity, laidOutV1, timelineTime]);

  const activeSubtitles: TranscriptSegment[] = useMemo(
    () => (media?.transcript || []).filter((s) => !s.isNg),
    [media?.transcript]
  );

  // 刻度尺标点
  const rulerTicks = useMemo(() => {
    const step = pxPerSec >= 70 ? 1 : pxPerSec >= 35 ? 2 : 5;
    const ticks: number[] = [];
    for (let t = 0; t <= Math.ceil(safeTotal + 1); t += step) {
      ticks.push(t);
    }
    return ticks;
  }, [safeTotal, pxPerSec]);

  /** 拖动刻度尺 / 轨道顶部实时移动播放头 */
  const handleRulerMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const container = e.currentTarget;
    const updateFromClientX = (clientX: number) => {
      const rect = container.getBoundingClientRect();
      const x = Math.max(0, clientX - rect.left);
      const t = Math.min(safeTotal, Math.max(0, x / pxPerSec));
      onSeekTimeline(Number(t.toFixed(2)));
    };
    updateFromClientX(e.clientX);

    const onMove = (ev: MouseEvent) => updateFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  /** 通用条块平移 / 左右修剪拖拽 */
  const startBarDrag = (
    e: React.MouseEvent,
    mode: 'move' | 'left' | 'right',
    initStart: number,
    initEnd: number,
    locked: boolean,
    onCommit: (nextStart: number, nextEnd: number) => void
  ) => {
    e.stopPropagation();
    if (locked) return;
    const startX = e.clientX;
    const minLen = 0.4;

    const snapTime = (val: number) => {
      if (!magnetOn) return val;
      if (Math.abs(val - timelineTime) * pxPerSec < 8) return timelineTime;
      return val;
    };

    const onMove = (ev: MouseEvent) => {
      const dt = (ev.clientX - startX) / pxPerSec;
      if (mode === 'move') {
        const dur = initEnd - initStart;
        const ns = Math.max(0, snapTime(initStart + dt));
        onCommit(Number(ns.toFixed(2)), Number((ns + dur).toFixed(2)));
      } else if (mode === 'left') {
        const ns = Math.max(0, Math.min(initEnd - minLen, snapTime(initStart + dt)));
        onCommit(Number(ns.toFixed(2)), initEnd);
      } else {
        const ne = Math.max(initStart + minLen, Math.min(safeTotal + 2, snapTime(initEnd + dt)));
        onCommit(initStart, Number(ne.toFixed(2)));
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const fitTimelineToView = () => {
    const el = tracksScrollRef.current;
    if (!el) return;
    const avail = Math.max(400, el.clientWidth - 40);
    setPxPerSec(Math.max(12, Math.min(140, Math.round(avail / Math.max(4, totalTimelineDuration || 10)))));
  };

  const thumbnails = media?.thumbnails || [];
  const waveform = media?.waveform || [];

  return (
    <div className="h-full flex flex-col bg-zinc-950 border border-zinc-800 rounded-xl overflow-hidden select-none">
      {/* 1. 剪映式顶部剪辑工具栏 */}
      <div className="h-9 shrink-0 px-2.5 border-b border-zinc-800 bg-zinc-900/90 flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1 overflow-x-auto">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            title="撤销 (Ctrl+Z)"
            className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 disabled:opacity-30"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            title="重做 (Ctrl+Y)"
            className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 disabled:opacity-30"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-zinc-800 mx-1" />

          <button
            onClick={onSplitAtPlayhead}
            disabled={!media}
            title="在播放头位置分割 (Ctrl+B)"
            className="px-2 py-1 rounded hover:bg-zinc-800 text-zinc-200 flex items-center gap-1 disabled:opacity-35"
          >
            <Scissors className="w-3.5 h-3.5 text-amber-400" />
            <span>分割</span>
          </button>

          <button
            onClick={() => onTrimSideAtPlayhead('left')}
            disabled={!media}
            title="裁剪播放头左侧多余片段"
            className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 disabled:opacity-35"
          >
            <ArrowLeftToLine className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onTrimSideAtPlayhead('right')}
            disabled={!media}
            title="裁剪播放头右侧多余片段"
            className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 disabled:opacity-35"
          >
            <ArrowRightToLine className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onDeleteSelected}
            disabled={!selectedEntity}
            title="删除选中片段 (Delete)"
            className="px-2 py-1 rounded hover:bg-red-500/20 text-zinc-300 hover:text-red-300 flex items-center gap-1 disabled:opacity-35"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>删除</span>
          </button>

          <div className="w-px h-4 bg-zinc-800 mx-1" />

          {/* 局部片段变速（支持剪映同款 1.1x） */}
          <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded-md px-1.5 py-0.5">
            <Gauge className="w-3.5 h-3.5 text-teal-400" />
            <span className="text-[11px] text-zinc-400">变速</span>
            <select
              disabled={!selectedV1Clip}
              value={selectedV1Clip?.speed ?? 1}
              onChange={(e) =>
                selectedV1Clip && onChangeVideoClipSpeed(selectedV1Clip.id, Number(e.target.value))
              }
              className="bg-transparent text-[11px] font-bold text-teal-300 focus:outline-none cursor-pointer"
            >
              {[0.8, 0.9, 1.0, 1.05, 1.1, 1.15, 1.2, 1.3, 1.5].map((sp) => (
                <option key={sp} value={sp} className="bg-zinc-900">
                  {sp}×
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 右侧磁吸与时间轴缩放 */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setMagnetOn((v) => !v)}
            title="时间轴自动磁吸对齐"
            className={`px-2 py-1 rounded flex items-center gap-1 text-[11px] ${
              magnetOn ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40' : 'text-zinc-400 hover:bg-zinc-800'
            }`}
          >
            <Magnet className="w-3 h-3" />
            <span className="hidden sm:inline">磁吸</span>
          </button>

          <button
            onClick={fitTimelineToView}
            title="自适应缩放全片"
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center gap-1 text-zinc-400">
            <button onClick={() => setPxPerSec((p) => Math.max(12, p - 10))} className="p-1 hover:text-white">
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={12}
              max={140}
              value={pxPerSec}
              onChange={(e) => setPxPerSec(Number(e.target.value))}
              className="w-20 accent-amber-400"
            />
            <button onClick={() => setPxPerSec((p) => Math.min(140, p + 10))} className="p-1 hover:text-white">
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 2. 多轨画布主体 */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* 左侧轨道头控制栏 */}
        <div className="w-[104px] shrink-0 border-r border-zinc-800 bg-zinc-900/50 flex flex-col">
          <div className="h-6 border-b border-zinc-800 flex items-center justify-center text-[10px] font-mono text-zinc-400">
            {formatDurationSec(timelineTime)}
          </div>

          {/* T1 */}
          <TrackHeaderRow
            icon={<Type className="w-3 h-3 text-amber-300" />}
            label="T1 字幕"
            heightClass="h-8"
            ctrl={timeline.tracks.t1}
            showEye
            onLock={() => onToggleTrackControl('t1', 'locked')}
            onEye={() => onToggleTrackControl('t1', 'hidden')}
          />

          {/* V2 */}
          <TrackHeaderRow
            icon={<ImageIcon className="w-3 h-3 text-sky-300" />}
            label="V2 B-roll"
            heightClass="h-10"
            ctrl={timeline.tracks.v2}
            showEye
            onLock={() => onToggleTrackControl('v2', 'locked')}
            onEye={() => onToggleTrackControl('v2', 'hidden')}
          />

          {/* V1 */}
          <TrackHeaderRow
            icon={<Film className="w-3 h-3 text-teal-300" />}
            label="V1 主轨"
            heightClass="h-16"
            ctrl={timeline.tracks.v1}
            showMute
            onLock={() => onToggleTrackControl('v1', 'locked')}
            onMute={() => onToggleTrackControl('v1', 'muted')}
          />

          {/* A1 */}
          <TrackHeaderRow
            icon={<Music className="w-3 h-3 text-purple-300" />}
            label="A1 BGM"
            heightClass="h-8"
            ctrl={timeline.tracks.a1}
            showMute
            onLock={() => onToggleTrackControl('a1', 'locked')}
            onMute={() => onToggleTrackControl('a1', 'muted')}
          />
        </div>

        {/* 右侧可横向滚动多轨画布 */}
        <div
          ref={tracksScrollRef}
          onClick={() => onSelectEntity(null)}
          className="flex-1 overflow-x-auto overflow-y-hidden relative bg-zinc-950"
        >
          <div style={{ width: trackWidthPx }} className="relative h-full flex flex-col">
            {/* 顶部时间刻度尺 */}
            <div
              onMouseDown={handleRulerMouseDown}
              className="h-6 border-b border-zinc-800 bg-zinc-900/40 relative cursor-ew-resize shrink-0"
            >
              {rulerTicks.map((t) => (
                <div
                  key={t}
                  style={{ left: t * pxPerSec }}
                  className="absolute top-0 bottom-0 border-l border-zinc-700/80 pl-1 text-[10px] font-mono text-zinc-500 leading-5 pointer-events-none"
                >
                  {formatDurationSec(t).slice(0, 5)}
                </div>
              ))}
            </div>

            {/* T1 字幕包装轨 */}
            <div
              className={`h-8 border-b border-zinc-800/60 relative shrink-0 ${
                timeline.tracks.t1.hidden ? 'opacity-35' : ''
              }`}
            >
              {activeSubtitles.map((seg) => {
                const isSel = selectedEntity?.track === 't1' && selectedEntity.id === seg.id;
                const leftPx = seg.start * pxPerSec;
                const widthPx = Math.max(18, (seg.end - seg.start) * pxPerSec);
                return (
                  <div
                    key={seg.id}
                    style={{ left: leftPx, width: widthPx }}
                    onMouseDown={(e) => {
                      onSelectEntity({ track: 't1', id: seg.id });
                      startBarDrag(e, 'move', seg.start, seg.end, timeline.tracks.t1.locked, (ns, ne) =>
                        onUpdateSubtitleTiming(seg.id, ns, ne)
                      );
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute top-1 bottom-1 rounded px-1.5 flex items-center text-[10px] cursor-grab active:cursor-grabbing truncate ${
                      isSel
                        ? 'bg-amber-500/35 border border-amber-300 text-amber-100 z-10'
                        : 'bg-amber-900/40 border border-amber-600/40 text-amber-200 hover:border-amber-400'
                    }`}
                  >
                    <span className="truncate">{seg.text}</span>
                    <div
                      onMouseDown={(e) =>
                        startBarDrag(e, 'right', seg.start, seg.end, timeline.tracks.t1.locked, (ns, ne) =>
                          onUpdateSubtitleTiming(seg.id, ns, ne)
                        )
                      }
                      className="w-1.5 h-full absolute right-0 top-0 cursor-ew-resize hover:bg-amber-300/60"
                    />
                  </div>
                );
              })}
            </div>

            {/* V2 多条 B-roll / 画中画轨 */}
            <div
              className={`h-10 border-b border-zinc-800/60 relative shrink-0 ${
                timeline.tracks.v2.hidden ? 'opacity-35' : ''
              }`}
            >
              {timeline.brollClips.map((br) => {
                const isSel = selectedEntity?.track === 'v2' && selectedEntity.id === br.id;
                const leftPx = br.start * pxPerSec;
                const widthPx = Math.max(28, (br.end - br.start) * pxPerSec);
                return (
                  <div
                    key={br.id}
                    style={{ left: leftPx, width: widthPx }}
                    onMouseDown={(e) => {
                      onSelectEntity({ track: 'v2', id: br.id });
                      startBarDrag(e, 'move', br.start, br.end, timeline.tracks.v2.locked, (ns, ne) =>
                        onUpdateBrollTiming(br.id, ns, ne)
                      );
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute top-1 bottom-1 rounded-md overflow-hidden flex items-center gap-1 px-1 cursor-grab active:cursor-grabbing ${
                      isSel
                        ? 'ring-2 ring-sky-400 bg-sky-500/30 text-white z-10'
                        : 'bg-sky-900/45 border border-sky-500/40 text-sky-100 hover:border-sky-400'
                    }`}
                  >
                    <div
                      onMouseDown={(e) =>
                        startBarDrag(e, 'left', br.start, br.end, timeline.tracks.v2.locked, (ns, ne) =>
                          onUpdateBrollTiming(br.id, ns, ne)
                        )
                      }
                      className="w-1.5 h-full absolute left-0 top-0 cursor-ew-resize hover:bg-sky-300/70"
                    />
                    {br.path && /\.(png|jpe?g|webp)$/i.test(br.path) && (
                      <img
                        src={getMediaStreamUrl(br.path)}
                        alt={br.label}
                        className="h-6 w-8 object-cover rounded shrink-0 pointer-events-none"
                      />
                    )}
                    <div className="min-w-0 flex-1 leading-tight">
                      <div className="text-[10px] font-bold truncate">{br.label}</div>
                      <div className="text-[9px] text-sky-300/80">
                        {br.displayMode === 'fullscreen' ? '全屏' : '画中画'}
                      </div>
                    </div>
                    <div
                      onMouseDown={(e) =>
                        startBarDrag(e, 'right', br.start, br.end, timeline.tracks.v2.locked, (ns, ne) =>
                          onUpdateBrollTiming(br.id, ns, ne)
                        )
                      }
                      className="w-1.5 h-full absolute right-0 top-0 cursor-ew-resize hover:bg-sky-300/70"
                    />
                  </div>
                );
              })}
            </div>

            {/* V1 主视频轨（对标剪映：青绿顶标 + 真实连续抽帧缩略图 + 底部青色音频波形） */}
            <div
              className={`h-16 border-b border-zinc-800/60 relative shrink-0 flex items-center ${
                timeline.tracks.v1.muted ? 'opacity-65' : ''
              }`}
            >
              {!media ? (
                <div className="pl-4 text-[11px] text-zinc-600">导入视频后自动渲染胶片缩略图与音频波形主轨</div>
              ) : (
                laidOutV1.map((clip) => {
                  const isSel = selectedEntity?.track === 'v1' && selectedEntity.id === clip.id;
                  const leftPx = clip.tlStart * pxPerSec;
                  const widthPx = Math.max(24, clip.tlDur * pxPerSec);
                  const totalDur = Math.max(0.5, media.duration || 10);

                  // 计算切片对应的波形切片
                  const startBucket = Math.floor((clip.sourceStart / totalDur) * waveform.length);
                  const endBucket = Math.max(startBucket + 2, Math.ceil((clip.sourceEnd / totalDur) * waveform.length));
                  const clipWave = waveform.slice(startBucket, endBucket);

                  return (
                    <div
                      key={clip.id}
                      style={{ left: leftPx, width: widthPx }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectEntity({ track: 'v1', id: clip.id });
                      }}
                      className={`absolute top-1 bottom-1 rounded-md overflow-hidden flex flex-col cursor-pointer bg-zinc-900 ${
                        isSel
                          ? 'ring-2 ring-white border border-teal-400 z-10 shadow-lg'
                          : 'border border-teal-600/70 hover:border-teal-400'
                      }`}
                    >
                      {/* 剪映风格青绿片段信息顶栏 */}
                      <div className="h-4 bg-teal-700/90 px-1.5 flex items-center gap-1.5 text-[10px] text-teal-50 shrink-0 truncate">
                        {Math.abs(clip.speed - 1) > 0.01 && (
                          <span className="font-bold text-amber-200 shrink-0">
                            变速 {clip.speed}×
                          </span>
                        )}
                        <span className="truncate font-semibold">{clip.label}</span>
                        <span className="font-mono text-[9px] text-teal-200 shrink-0">
                          {formatDurationSec(clip.tlDur)}
                        </span>
                      </div>

                      {/* 中部连续关键帧缩略图 */}
                      <div className="flex-1 relative overflow-hidden flex bg-zinc-950">
                        {thumbnails.length > 0 ? (
                          <div className="w-full h-full flex overflow-hidden">
                            {Array.from({ length: Math.max(1, Math.ceil(widthPx / 48)) }).map((_, idx) => {
                              const thumbIdx = Math.min(
                                thumbnails.length - 1,
                                Math.floor(((clip.sourceStart + (idx / Math.max(1, Math.ceil(widthPx / 48))) * (clip.sourceEnd - clip.sourceStart)) / totalDur) * thumbnails.length)
                              );
                              return (
                                <img
                                  key={idx}
                                  src={getMediaStreamUrl(thumbnails[thumbIdx])}
                                  alt=""
                                  className="h-full w-12 object-cover shrink-0 pointer-events-none opacity-90"
                                />
                              );
                            })}
                          </div>
                        ) : (
                          <div className="w-full h-full bg-gradient-to-r from-zinc-800 to-zinc-900" />
                        )}

                        {/* 底部叠加青色音频波形 */}
                        <div className="absolute left-0 right-0 bottom-0 h-4 bg-teal-950/75 border-t border-teal-500/40 flex items-end gap-[1px] px-0.5 pointer-events-none">
                          {(clipWave.length > 0 ? clipWave : [0.3, 0.5, 0.4, 0.6]).map((amp, i) => (
                            <div
                              key={i}
                              style={{ height: `${Math.round(amp * 100)}%` }}
                              className="flex-1 bg-teal-400/80 min-w-[1px] rounded-t-[1px]"
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* A1 BGM 音轨 */}
            <div
              className={`h-8 relative shrink-0 ${timeline.tracks.a1.muted ? 'opacity-35' : ''}`}
            >
              {bgmName && (
                <div
                  style={{
                    left: Math.max(0, timeline.bgmOffsetSec * pxPerSec),
                    width: Math.max(60, (safeTotal - timeline.bgmOffsetSec) * pxPerSec),
                  }}
                  onMouseDown={(e) => {
                    onSelectEntity({ track: 'a1', id: 'bgm_main' });
                    startBarDrag(
                      e,
                      'move',
                      timeline.bgmOffsetSec,
                      safeTotal,
                      timeline.tracks.a1.locked,
                      (ns) => onUpdateBgmOffset(ns)
                    );
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className={`absolute top-1 bottom-1 rounded px-2 flex items-center gap-1.5 text-[10px] cursor-grab ${
                    selectedEntity?.track === 'a1'
                      ? 'bg-purple-500/40 border border-purple-300 text-white'
                      : 'bg-purple-900/45 border border-purple-500/40 text-purple-200'
                  }`}
                >
                  <Music className="w-3 h-3 shrink-0" />
                  <span className="truncate">BGM：{bgmName}（人声自动闪避）</span>
                </div>
              )}
            </div>

            {/* 全高白色播放头竖线（对标剪映截图） */}
            <div
              style={{ left: timelineTime * pxPerSec }}
              className="absolute top-0 bottom-0 w-[1.5px] bg-white z-30 pointer-events-none shadow-[0_0_8px_rgba(255,255,255,0.8)]"
            >
              <div className="w-2.5 h-3.5 -ml-[4px] bg-white rounded-t-sm rounded-b-[4px] shadow" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface TrackHeaderRowProps {
  icon: React.ReactNode;
  label: string;
  heightClass: string;
  ctrl: { locked: boolean; hidden: boolean; muted: boolean };
  showEye?: boolean;
  showMute?: boolean;
  onLock: () => void;
  onEye?: () => void;
  onMute?: () => void;
}

const TrackHeaderRow: React.FC<TrackHeaderRowProps> = ({
  icon,
  label,
  heightClass,
  ctrl,
  showEye,
  showMute,
  onLock,
  onEye,
  onMute,
}) => (
  <div className={`${heightClass} px-2 border-b border-zinc-800/60 flex flex-col justify-center gap-1`}>
    <div className="flex items-center gap-1 text-[10px] font-semibold text-zinc-300 truncate">
      {icon}
      <span className="truncate">{label}</span>
    </div>
    <div className="flex items-center gap-1.5 text-zinc-500">
      <button
        onClick={onLock}
        title={ctrl.locked ? '解锁轨道' : '锁定轨道'}
        className={`hover:text-zinc-200 ${ctrl.locked ? 'text-amber-400' : ''}`}
      >
        {ctrl.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
      </button>
      {showEye && (
        <button
          onClick={onEye}
          title={ctrl.hidden ? '显示轨道' : '隐藏轨道'}
          className={`hover:text-zinc-200 ${ctrl.hidden ? 'text-red-400' : ''}`}
        >
          {ctrl.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
        </button>
      )}
      {showMute && (
        <button
          onClick={onMute}
          title={ctrl.muted ? '取消静音' : '轨道静音'}
          className={`hover:text-zinc-200 ${ctrl.muted ? 'text-red-400' : ''}`}
        >
          {ctrl.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
        </button>
      )}
    </div>
  </div>
);
