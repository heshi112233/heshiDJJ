import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Film,
  FileText,
  Move,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  OVERLAY_ELEMENT_LABELS,
  SUBTITLE_PRESETS,
  createDefaultOverlayLayout,
} from '../data/presets';
import { formatDurationSec, getMediaStreamUrl } from '../services/api';
import {
  BrollTrackClip,
  FineCutConfig,
  MediaItem,
  OverlayBoxTransform,
  OverlayElementId,
  TimelineState,
  TranscriptSegment,
  WorkflowMode,
} from '../types/studio';

interface CenterStageProps {
  mode: WorkflowMode;
  media: MediaItem | null;
  timeline: TimelineState;
  timelineTime: number;
  totalTimelineDuration: number;
  activeBrollId: string | null;
  fineConfig: FineCutConfig;
  showSafeZones: boolean;
  selectedOverlay: OverlayElementId | null;
  onTimelineTimeChange: (t: number) => void;
  onSelectOverlay: (id: OverlayElementId | null) => void;
  onUpdateOverlayBox: (id: OverlayElementId, patch: Partial<OverlayBoxTransform>) => void;
  onUpdateActiveBrollLayout: (brollId: string, patch: Partial<OverlayBoxTransform>) => void;
  onResetOverlayLayout: (id?: OverlayElementId) => void;
  timelinePanel: React.ReactNode;
  transcriptPanel: React.ReactNode;
}

export const CenterStage: React.FC<CenterStageProps> = ({
  mode,
  media,
  timeline,
  timelineTime,
  totalTimelineDuration,
  activeBrollId,
  fineConfig,
  showSafeZones,
  selectedOverlay,
  onTimelineTimeChange,
  onSelectOverlay,
  onUpdateOverlayBox,
  onUpdateActiveBrollLayout,
  onResetOverlayLayout,
  timelinePanel,
  transcriptPanel,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const canvasBoxRef = useRef<HTMLDivElement>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [stageSize, setStageSize] = useState({ w: 310, h: 550 });
  const [snapCenterX, setSnapCenterX] = useState(false);
  const [bottomTab, setBottomTab] = useState<'timeline' | 'transcript'>('timeline');
  const [showBottomDeck, setShowBottomDeck] = useState(true);

  const targetRatio = useMemo(() => {
    if (mode === 'rough' || fineConfig.targetAspect === 'original') {
      if (media?.width && media?.height) return media.width / media.height;
      return 9 / 16;
    }
    if (fineConfig.targetAspect === '9:16') return 9 / 16;
    if (fineConfig.targetAspect === '3:4') return 3 / 4;
    return 16 / 9;
  }, [mode, fineConfig.targetAspect, media]);

  // 铺开 V1 保留片段与时间轴映射表
  const laidOutV1 = useMemo(() => {
    let cursor = 0;
    return timeline.videoClips
      .filter((c) => !c.deleted)
      .map((c) => {
        const dur = Math.max(0.08, (c.sourceEnd - c.sourceStart) / (c.speed || 1));
        const tlStart = cursor;
        const tlEnd = cursor + dur;
        cursor = tlEnd;
        return { ...c, tlStart, tlEnd };
      });
  }, [timeline.videoClips]);

  // 根据容器自适应画布尺寸
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    const calc = () => {
      const rect = el.getBoundingClientRect();
      const maxW = Math.max(180, rect.width - 28);
      const maxH = Math.max(180, rect.height - 20);
      let w = maxH * targetRatio;
      let h = maxH;
      if (w > maxW) {
        w = maxW;
        h = maxW / targetRatio;
      }
      setStageSize({ w: Math.round(w), h: Math.round(h) });
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [targetRatio]);

  // 暂停或外部拖动播放头时，同步定位 <video> 源帧
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !laidOutV1.length) return;
    if (isPlaying) return;
    const hit =
      laidOutV1.find((c) => timelineTime >= c.tlStart && timelineTime <= c.tlEnd) ||
      laidOutV1[laidOutV1.length - 1];
    if (!hit) return;
    const localOffset = Math.max(0, timelineTime - hit.tlStart);
    const targetSrcTime = Math.min(hit.sourceEnd, hit.sourceStart + localOffset * (hit.speed || 1));
    if (Math.abs(v.currentTime - targetSrcTime) > 0.08) {
      v.currentTime = targetSrcTime;
    }
    v.playbackRate = hit.speed || 1;
  }, [timelineTime, laidOutV1, isPlaying]);

  useEffect(() => {
    setIsPlaying(false);
  }, [media?.id]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v || !laidOutV1.length) return;
    if (v.paused) {
      const hit = laidOutV1.find((c) => timelineTime >= c.tlStart && timelineTime <= c.tlEnd) || laidOutV1[0];
      if (hit) {
        const localOffset = Math.max(0, timelineTime - hit.tlStart);
        v.currentTime = Math.min(hit.sourceEnd, hit.sourceStart + localOffset * (hit.speed || 1));
        v.playbackRate = hit.speed || 1;
      }
      v.play().catch(() => {});
      setIsPlaying(true);
    } else {
      v.pause();
      setIsPlaying(false);
    }
  };

  /** 播放过程中实时映射当前视频源时间到时间轴坐标，遇到已删段自动跳下一保留段 */
  const handleVideoTimeUpdate = () => {
    const v = videoRef.current;
    if (!v || !isPlaying || !laidOutV1.length) return;
    const srcT = v.currentTime;
    const hitIdx = laidOutV1.findIndex((c) => srcT >= c.sourceStart - 0.05 && srcT <= c.sourceEnd + 0.03);
    if (hitIdx >= 0) {
      const hit = laidOutV1[hitIdx];
      v.playbackRate = hit.speed || 1;
      v.muted = isMuted || Boolean(hit.muted) || timeline.tracks.v1.muted;
      if (srcT >= hit.sourceEnd - 0.04) {
        const next = laidOutV1[hitIdx + 1];
        if (next) {
          v.currentTime = next.sourceStart;
          v.playbackRate = next.speed || 1;
          onTimelineTimeChange(Number(next.tlStart.toFixed(2)));
        } else {
          v.pause();
          setIsPlaying(false);
          onTimelineTimeChange(0);
        }
      } else {
        const tlPos = hit.tlStart + (srcT - hit.sourceStart) / (hit.speed || 1);
        onTimelineTimeChange(Number(tlPos.toFixed(2)));
      }
    } else {
      // 落入被剪掉的区间，自动跳到下一保留片段
      const next = laidOutV1.find((c) => c.sourceStart > srcT);
      if (next) {
        v.currentTime = next.sourceStart;
        onTimelineTimeChange(Number(next.tlStart.toFixed(2)));
      } else {
        v.pause();
        setIsPlaying(false);
        onTimelineTimeChange(0);
      }
    }
  };

  /** 当前时间轴上生效的 B-roll（或用户选中的那条 B-roll 便于直接调位置） */
  const currentActiveBroll: BrollTrackClip | null = useMemo(() => {
    if (timeline.tracks.v2.hidden) return null;
    const atPlayhead = timeline.brollClips.find(
      (b) => timelineTime >= b.start && timelineTime <= b.end && b.path
    );
    if (atPlayhead) return atPlayhead;
    if (!isPlaying && activeBrollId) {
      return timeline.brollClips.find((b) => b.id === activeBrollId && b.path) || null;
    }
    return null;
  }, [timeline.brollClips, timeline.tracks.v2.hidden, timelineTime, isPlaying, activeBrollId]);

  const activeBrollBox = currentActiveBroll?.layout || fineConfig.overlayLayout.brollPip;

  const commitOverlayPatch = (id: OverlayElementId, patch: Partial<OverlayBoxTransform>) => {
    if (id === 'brollPip' && currentActiveBroll) {
      onUpdateActiveBrollLayout(currentActiveBroll.id, patch);
    } else {
      onUpdateOverlayBox(id, patch);
    }
  };

  const startDragMove = (id: OverlayElementId, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onSelectOverlay(id);

    const boxEl = canvasBoxRef.current;
    if (!boxEl) return;
    const rect = boxEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const initial =
      id === 'brollPip' && currentActiveBroll
        ? currentActiveBroll.layout
        : fineConfig.overlayLayout[id] || createDefaultOverlayLayout(fineConfig.targetAspect)[id];

    const onMove = (ev: MouseEvent) => {
      const dxPct = ((ev.clientX - startX) / rect.width) * 100;
      const dyPct = ((ev.clientY - startY) / rect.height) * 100;
      let nextX = Math.max(5, Math.min(95, Number((initial.xPct + dxPct).toFixed(1))));
      const nextY = Math.max(4, Math.min(96, Number((initial.yPct + dyPct).toFixed(1))));

      if (Math.abs(nextX - 50) <= 2.2) {
        nextX = 50;
        setSnapCenterX(true);
      } else {
        setSnapCenterX(false);
      }
      commitOverlayPatch(id, { xPct: nextX, yPct: nextY });
    };

    const onUp = () => {
      setSnapCenterX(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResize = (id: OverlayElementId, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onSelectOverlay(id);

    const boxEl = canvasBoxRef.current;
    if (!boxEl) return;
    const rect = boxEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const initial =
      id === 'brollPip' && currentActiveBroll
        ? currentActiveBroll.layout
        : fineConfig.overlayLayout[id] || createDefaultOverlayLayout(fineConfig.targetAspect)[id];

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;

      if (id === 'progressBar') {
        const dw = (dx / rect.width) * 200;
        const dh = (dy / rect.height) * 100;
        commitOverlayPatch(id, {
          widthPct: Math.max(25, Math.min(96, Number(((initial.widthPct ?? 82) + dw).toFixed(1)))),
          heightPct: Math.max(0.5, Math.min(3.8, Number(((initial.heightPct ?? 1.1) + dh).toFixed(2)))),
        });
      } else if (id === 'brollPip') {
        const dw = (dx / rect.width) * 160;
        const dh = (dy / rect.height) * 160;
        commitOverlayPatch(id, {
          widthPct: Math.max(16, Math.min(90, Number(((initial.widthPct ?? 38) + dw).toFixed(1)))),
          heightPct: Math.max(12, Math.min(80, Number(((initial.heightPct ?? 22) + dh).toFixed(1)))),
        });
      } else {
        const delta = (dx + dy) / 140;
        const nextScale = Math.max(0.5, Math.min(2.2, Number(((initial.scale || 1) + delta).toFixed(2))));
        commitOverlayPatch(id, { scale: nextScale });
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const activeSubtitle = useMemo(() => {
    if (timeline.tracks.t1.hidden) return '';
    const list: TranscriptSegment[] = media?.transcript || [];
    const hit = list.find((s) => !s.isNg && timelineTime >= s.start && timelineTime <= s.end);
    if (hit) return hit.text;
    const firstValid = list.find((s) => !s.isNg);
    if (!isPlaying && firstValid) return firstValid.text;
    if (!isPlaying && list.length === 0) return '这里是动态语义字幕预览区（可点击拖动）';
    return '';
  }, [media?.transcript, timelineTime, isPlaying, timeline.tracks.t1.hidden]);

  const activePreset = useMemo(
    () => SUBTITLE_PRESETS.find((p) => p.id === fineConfig.subtitlePresetId) || SUBTITLE_PRESETS[0],
    [fineConfig.subtitlePresetId]
  );

  const scaleToStage = stageSize.w / 1080;
  const displayDur = Math.max(0, totalTimelineDuration || media?.duration || 0);
  const selectedBox =
    selectedOverlay === 'brollPip' && currentActiveBroll
      ? currentActiveBroll.layout
      : selectedOverlay
        ? fineConfig.overlayLayout[selectedOverlay]
        : null;

  return (
    <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-zinc-950">
      {/* 顶部微调工具条 */}
      <div className="h-9 shrink-0 border-b border-zinc-800/90 bg-zinc-900/50 px-3 flex items-center justify-between gap-2 text-xs">
        {mode === 'fine' && selectedOverlay && selectedBox ? (
          <div className="flex items-center gap-3 min-w-0 overflow-x-auto">
            <span className="px-2 py-0.5 rounded bg-amber-400/20 text-amber-300 font-bold shrink-0 flex items-center gap-1">
              <Move className="w-3 h-3" />
              {selectedOverlay === 'brollPip' && currentActiveBroll
                ? `B-roll：${currentActiveBroll.label}`
                : OVERLAY_ELEMENT_LABELS[selectedOverlay]}
            </span>
            <label className="flex items-center gap-1 text-zinc-400 shrink-0">
              X:
              <input
                type="number"
                min={5}
                max={95}
                value={Math.round(selectedBox.xPct)}
                onChange={(e) => commitOverlayPatch(selectedOverlay, { xPct: Number(e.target.value) })}
                className="w-12 bg-zinc-950 border border-zinc-700 rounded px-1.5 py-0.5 text-zinc-100"
              />
              %
            </label>
            <label className="flex items-center gap-1 text-zinc-400 shrink-0">
              Y:
              <input
                type="number"
                min={4}
                max={96}
                value={Math.round(selectedBox.yPct)}
                onChange={(e) => commitOverlayPatch(selectedOverlay, { yPct: Number(e.target.value) })}
                className="w-12 bg-zinc-950 border border-zinc-700 rounded px-1.5 py-0.5 text-zinc-100"
              />
              %
            </label>
            {selectedOverlay === 'progressBar' || selectedOverlay === 'brollPip' ? (
              <>
                <label className="flex items-center gap-1 text-zinc-400 shrink-0">
                  宽:
                  <input
                    type="range"
                    min={18}
                    max={96}
                    step={1}
                    value={selectedBox.widthPct ?? 50}
                    onChange={(e) => commitOverlayPatch(selectedOverlay, { widthPct: Number(e.target.value) })}
                    className="w-16 accent-amber-400"
                  />
                  <span className="text-zinc-200">{Math.round(selectedBox.widthPct ?? 50)}%</span>
                </label>
                <label className="flex items-center gap-1 text-zinc-400 shrink-0">
                  高:
                  <input
                    type="range"
                    min={selectedOverlay === 'progressBar' ? 0.5 : 12}
                    max={selectedOverlay === 'progressBar' ? 3.8 : 75}
                    step={selectedOverlay === 'progressBar' ? 0.1 : 1}
                    value={selectedBox.heightPct ?? 1.1}
                    onChange={(e) => commitOverlayPatch(selectedOverlay, { heightPct: Number(e.target.value) })}
                    className="w-16 accent-amber-400"
                  />
                </label>
              </>
            ) : (
              <label className="flex items-center gap-1.5 text-zinc-400 shrink-0">
                大小:
                <input
                  type="range"
                  min={0.5}
                  max={2.2}
                  step={0.05}
                  value={selectedBox.scale}
                  onChange={(e) => commitOverlayPatch(selectedOverlay, { scale: Number(e.target.value) })}
                  className="w-20 accent-amber-400"
                />
                <span className="text-zinc-200">{selectedBox.scale.toFixed(2)}×</span>
              </label>
            )}
            <button
              onClick={() => onResetOverlayLayout(selectedOverlay)}
              className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 flex items-center gap-1 shrink-0"
            >
              <RotateCcw className="w-3 h-3" /> 复位此项
            </button>
          </div>
        ) : (
          <div className="text-zinc-400 truncate">
            {mode === 'fine'
              ? '工作区所见即所得：点击标题/字幕/Hook/B-roll/进度条拖拽位置，拖角标手柄调大小；下方时间轴可直接切割变速'
              : '粗剪预览舞台 · 下方时间轴可按帧裁剪、变速与审修口误 NG'}
          </div>
        )}

        {mode === 'fine' && (
          <button
            onClick={() => onResetOverlayLayout()}
            className="px-2 py-1 rounded bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 text-[11px] flex items-center gap-1 shrink-0"
          >
            <RotateCcw className="w-3 h-3" /> 全部复位
          </button>
        )}
      </div>

      {/* 中央视频预览 + 交互式叠加画布 */}
      <div
        ref={stageContainerRef}
        onClick={() => onSelectOverlay(null)}
        className="flex-1 min-h-0 flex items-center justify-center p-2.5 overflow-hidden relative bg-[radial-gradient(circle_at_center,rgba(251,191,36,0.06),transparent_65%)]"
      >
        <div
          ref={canvasBoxRef}
          style={{ width: stageSize.w, height: stageSize.h }}
          onClick={(e) => e.stopPropagation()}
          className="relative rounded-xl overflow-hidden border border-zinc-800 bg-zinc-900 shadow-2xl select-none"
        >
          {mode === 'fine' && fineConfig.bgMode !== 'solid' && (
            <div className="absolute inset-0 bg-gradient-to-br from-zinc-900 via-zinc-950 to-amber-950/30 opacity-90" />
          )}

          {media ? (
            <video
              ref={videoRef}
              src={getMediaStreamUrl(media.path)}
              muted={isMuted}
              onTimeUpdate={handleVideoTimeUpdate}
              onEnded={() => setIsPlaying(false)}
              onClick={() => {
                onSelectOverlay(null);
                togglePlay();
              }}
              className="relative z-0 w-full h-full object-contain cursor-pointer"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-zinc-500 text-xs px-6 text-center gap-2">
              <div className="w-12 h-12 rounded-2xl bg-zinc-800/70 flex items-center justify-center text-amber-400 font-black text-base">
                鹤诗
              </div>
              <div>请在左侧扫描文件夹或拖拽导入视频素材</div>
            </div>
          )}

          {/* 全屏模式 B-roll 覆层 */}
          {mode === 'fine' && currentActiveBroll && currentActiveBroll.displayMode === 'fullscreen' && (
            <div className="absolute inset-0 z-10 bg-black/90 flex items-center justify-center pointer-events-none">
              <img
                src={getMediaStreamUrl(currentActiveBroll.path)}
                alt={currentActiveBroll.label}
                className="w-full h-full object-cover animate-pulse [animation-duration:4s]"
              />
            </div>
          )}

          {mode === 'fine' && showSafeZones && (
            <div className="absolute inset-0 z-10 pointer-events-none">
              <div className="absolute bottom-0 left-0 right-0 h-[15%] bg-sky-500/15 border-t border-dashed border-sky-400/70 flex items-center justify-center text-[10px] text-sky-300 font-semibold">
                平台标题/文案避让区 (底部 15%)
              </div>
              <div className="absolute right-0 top-[35%] bottom-[15%] w-[14%] bg-sky-500/15 border-l border-dashed border-sky-400/70 flex items-center justify-center text-[10px] text-sky-300 text-center leading-tight px-1">
                点赞互动避让
              </div>
            </div>
          )}

          {snapCenterX && (
            <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[1.5px] bg-amber-400 z-30 pointer-events-none shadow-[0_0_8px_rgba(251,191,36,0.9)]" />
          )}

          {mode === 'fine' && (
            <div className="absolute inset-0 z-20 pointer-events-none">
              {/* 画中画 B-roll 窗（多条随时间轴实时显示，或选中即显方便拖拽） */}
              {(currentActiveBroll?.displayMode === 'pip' || (!currentActiveBroll && fineConfig.brollPath)) && (
                <DraggableOverlayBox
                  id="brollPip"
                  label={currentActiveBroll ? `B-roll: ${currentActiveBroll.label}` : 'B-roll 画中画'}
                  box={activeBrollBox}
                  selected={selectedOverlay === 'brollPip'}
                  isBoxSized
                  onMouseDown={(e) => startDragMove('brollPip', e)}
                  onResizeDown={(e) => startResize('brollPip', e)}
                >
                  <div className="w-full h-full rounded-lg border border-amber-400/70 bg-zinc-900/90 overflow-hidden flex items-center justify-center text-[10px] text-amber-200 relative shadow-xl">
                    <img
                      src={getMediaStreamUrl((currentActiveBroll?.path || fineConfig.brollPath)!)}
                      alt="B-roll"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-1 right-1 px-1 rounded bg-black/75 text-[9px] font-mono">
                      {currentActiveBroll
                        ? `${currentActiveBroll.start}s-${currentActiveBroll.end}s`
                        : `${fineConfig.brollStart}s-${fineConfig.brollEnd}s`}
                    </span>
                  </div>
                </DraggableOverlayBox>
              )}

              {fineConfig.showTitle && (
                <DraggableOverlayBox
                  id="title"
                  label="主题大标题"
                  box={fineConfig.overlayLayout.title}
                  selected={selectedOverlay === 'title'}
                  onMouseDown={(e) => startDragMove('title', e)}
                  onResizeDown={(e) => startResize('title', e)}
                >
                  <div
                    style={{
                      fontSize: Math.max(12, Math.round(62 * scaleToStage * fineConfig.overlayLayout.title.scale)),
                      textShadow: '0 2px 8px rgba(0,0,0,0.95)',
                    }}
                    className="font-black text-white text-center whitespace-nowrap px-2 leading-tight"
                  >
                    {fineConfig.titleText.trim() || '双击或右侧输入主题大标题'}
                  </div>
                </DraggableOverlayBox>
              )}

              {fineConfig.showHook && (!isPlaying || timelineTime <= fineConfig.hookDurationSec) && (
                <DraggableOverlayBox
                  id="hook"
                  label="开场 Hook"
                  box={fineConfig.overlayLayout.hook}
                  selected={selectedOverlay === 'hook'}
                  onMouseDown={(e) => startDragMove('hook', e)}
                  onResizeDown={(e) => startResize('hook', e)}
                >
                  <div
                    style={{
                      fontSize: Math.max(13, Math.round(74 * scaleToStage * fineConfig.overlayLayout.hook.scale)),
                      textShadow: '0 3px 10px rgba(0,0,0,0.98)',
                    }}
                    className="font-black text-amber-300 text-center whitespace-nowrap px-2.5 py-0.5 rounded bg-black/45"
                  >
                    {fineConfig.hookText.trim() || '开场3秒爆点 Hook'}
                  </div>
                </DraggableOverlayBox>
              )}

              {activeSubtitle && (
                <DraggableOverlayBox
                  id="subtitle"
                  label="动态字幕区"
                  box={fineConfig.overlayLayout.subtitle}
                  selected={selectedOverlay === 'subtitle'}
                  onMouseDown={(e) => startDragMove('subtitle', e)}
                  onResizeDown={(e) => startResize('subtitle', e)}
                >
                  <div
                    style={{
                      fontSize: Math.max(11, Math.round(54 * scaleToStage * fineConfig.overlayLayout.subtitle.scale)),
                      color: activePreset.primaryColor,
                      backgroundColor: activePreset.hasBox ? activePreset.boxBg : 'transparent',
                      textShadow: activePreset.hasBox
                        ? 'none'
                        : `0 2px 6px ${activePreset.outlineColor}, 0 0 3px ${activePreset.outlineColor}`,
                    }}
                    className="font-extrabold text-center whitespace-nowrap px-2.5 py-0.5 rounded leading-tight"
                  >
                    {activeSubtitle}
                  </div>
                </DraggableOverlayBox>
              )}

              {fineConfig.showIpBadge && (
                <DraggableOverlayBox
                  id="ipBadge"
                  label="IP 胶囊标"
                  box={fineConfig.overlayLayout.ipBadge}
                  selected={selectedOverlay === 'ipBadge'}
                  onMouseDown={(e) => startDragMove('ipBadge', e)}
                  onResizeDown={(e) => startResize('ipBadge', e)}
                >
                  <div
                    style={{
                      fontSize: Math.max(10, Math.round(34 * scaleToStage * fineConfig.overlayLayout.ipBadge.scale)),
                    }}
                    className="px-3 py-1 rounded-full bg-gradient-to-r from-amber-400 to-orange-400 text-zinc-950 font-black whitespace-nowrap shadow-lg"
                  >
                    {fineConfig.ipBadgeText.trim() || '请填写 IP 名称'}
                  </div>
                </DraggableOverlayBox>
              )}

              {fineConfig.showProgressBar && (
                <DraggableOverlayBox
                  id="progressBar"
                  label="进度条"
                  box={fineConfig.overlayLayout.progressBar}
                  selected={selectedOverlay === 'progressBar'}
                  isProgressBar
                  onMouseDown={(e) => startDragMove('progressBar', e)}
                  onResizeDown={(e) => startResize('progressBar', e)}
                >
                  <div className="w-full h-full rounded-full bg-zinc-700/80 overflow-hidden relative flex">
                    <div
                      style={{
                        width: displayDur > 0 ? `${Math.min(100, (timelineTime / displayDur) * 100)}%` : '38%',
                      }}
                      className="h-full bg-gradient-to-r from-amber-400 to-orange-400 rounded-full"
                    />
                    {fineConfig.progressStyle === 'chapters' &&
                      Array.from({ length: Math.max(1, fineConfig.chapterCount - 1) }).map((_, idx) => (
                        <div
                          key={idx}
                          style={{ left: `${((idx + 1) / fineConfig.chapterCount) * 100}%` }}
                          className="absolute top-0 bottom-0 w-[2px] bg-zinc-950"
                        />
                      ))}
                  </div>
                </DraggableOverlayBox>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 底部：播放控制条 + 剪映式多轨时间轴 / 逐字稿双视图 */}
      <div className="shrink-0 border-t border-zinc-800 bg-zinc-900/75 px-3 py-1.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick={togglePlay}
              disabled={!media}
              className="w-7 h-7 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 flex items-center justify-center disabled:opacity-40 shrink-0"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>

            <span className="text-[11px] font-mono text-zinc-200">
              {formatDurationSec(timelineTime)} / {formatDurationSec(displayDur)}
            </span>

            <button
              onClick={() => setIsMuted((v) => !v)}
              className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
            >
              {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex items-center bg-zinc-950 p-0.5 rounded-lg border border-zinc-800 text-[11px]">
              <button
                onClick={() => {
                  setBottomTab('timeline');
                  setShowBottomDeck(true);
                }}
                className={`px-2.5 py-1 rounded flex items-center gap-1 transition ${
                  bottomTab === 'timeline'
                    ? 'bg-teal-500/20 text-teal-300 font-bold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Film className="w-3 h-3" />
                <span>多轨时间轴</span>
              </button>
              <button
                onClick={() => {
                  setBottomTab('transcript');
                  setShowBottomDeck(true);
                }}
                className={`px-2.5 py-1 rounded flex items-center gap-1 transition ${
                  bottomTab === 'transcript'
                    ? 'bg-amber-500/20 text-amber-300 font-bold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <FileText className="w-3 h-3" />
                <span>逐字稿与高光</span>
              </button>
            </div>

            <button
              onClick={() => setShowBottomDeck((v) => !v)}
              className="p-1.5 rounded-lg bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
              title={showBottomDeck ? '收起底部工作区' : '展开底部工作区'}
            >
              {showBottomDeck ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {showBottomDeck && (
          <div className="h-[246px] overflow-hidden">
            {bottomTab === 'timeline' ? timelinePanel : transcriptPanel}
          </div>
        )}
      </div>
    </main>
  );
};

interface DraggableOverlayBoxProps {
  id: OverlayElementId;
  label: string;
  box: OverlayBoxTransform;
  selected: boolean;
  isBoxSized?: boolean;
  isProgressBar?: boolean;
  onMouseDown: (e: React.MouseEvent) => void;
  onResizeDown: (e: React.MouseEvent) => void;
  children: React.ReactNode;
}

const DraggableOverlayBox: React.FC<DraggableOverlayBoxProps> = ({
  label,
  box,
  selected,
  isBoxSized,
  isProgressBar,
  onMouseDown,
  onResizeDown,
  children,
}) => {
  const style: React.CSSProperties = {
    left: `${box.xPct}%`,
    top: `${box.yPct}%`,
    transform: 'translate(-50%, -50%)',
    ...(isBoxSized
      ? {
          width: `${box.widthPct ?? 38}%`,
          height: `${box.heightPct ?? 22}%`,
        }
      : isProgressBar
        ? {
            width: `${box.widthPct ?? 82}%`,
            height: `${Math.max(0.8, box.heightPct ?? 1.1)}%`,
            minHeight: '7px',
          }
        : {}),
  };

  return (
    <div
      style={style}
      onMouseDown={onMouseDown}
      onClick={(e) => e.stopPropagation()}
      className={`absolute pointer-events-auto cursor-move group transition-shadow ${
        selected
          ? 'ring-2 ring-amber-400 rounded-md bg-amber-400/10 z-30'
          : 'hover:ring-1 hover:ring-amber-300/60 rounded-md z-20'
      }`}
    >
      {selected && (
        <div className="absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-amber-400 text-zinc-950 text-[10px] font-bold whitespace-nowrap pointer-events-none shadow">
          {label}
        </div>
      )}
      {children}
      <div
        onMouseDown={onResizeDown}
        title="拖拽调整大小"
        className={`absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-amber-400 border-2 border-zinc-950 cursor-nwse-resize shadow ${
          selected ? 'opacity-100 scale-100' : 'opacity-0 group-hover:opacity-90'
        } transition`}
      />
    </div>
  );
};
