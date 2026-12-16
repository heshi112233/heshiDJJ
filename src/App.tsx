import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AgentBridgeModal } from './components/AgentBridgeModal';
import { CenterStage } from './components/CenterStage';
import { FineCutPanel } from './components/FineCutPanel';
import { LeftMediaPanel } from './components/LeftMediaPanel';
import { RoughCutPanel } from './components/RoughCutPanel';
import { SettingsModal } from './components/SettingsModal';
import { TimelineWorkspace } from './components/TimelineWorkspace';
import { TopBar } from './components/TopBar';
import { TranscriptEditor } from './components/TranscriptEditor';
import {
  DEFAULT_ROUGH_CUT_CONFIG,
  GitHubWorkflowPreset,
  buildStaticTakeoverPrompt,
  createDefaultAiSettings,
  createDefaultFineCutConfig,
  createDefaultOverlayLayout,
  createInitialTimeline,
} from './data/presets';
import {
  AgentControlStatus,
  analyzeFineCutHighlights,
  analyzeRoughCut,
  detectNgInTranscript,
  extractFineCutKeywords,
  fetchAgentControlStatus,
  fetchHealth,
  fetchTakeoverPrompt,
  fetchTimelineAssets,
  generateBrollBatch,
  requestDirectorPlan,
  scanMediaDirectory,
  startFineCutExport,
  startRoughCutExport,
  subscribeAgentEvents,
  subscribeJobEvents,
  syncWorkspaceToServer,
  transcribeMedia,
  updateAgentControlSettings,
  uploadMediaFiles,
} from './services/api';
import {
  AiSettings,
  AspectRatioTarget,
  BrollTrackClip,
  FineCutConfig,
  JobState,
  MediaItem,
  OverlayBoxTransform,
  OverlayElementId,
  RoughCutConfig,
  RuntimeHealth,
  SelectedTimelineEntity,
  TimelineState,
  TranscriptSegment,
  VideoTrackClip,
  WorkflowMode,
} from './types/studio';

const AI_SETTINGS_STORAGE_KEY = 'heshi_video_studio_multimodel_v2';

function loadSavedAiSettings(): AiSettings {
  const def = createDefaultAiSettings();
  try {
    const raw = localStorage.getItem(AI_SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...def,
        ...parsed,
        sharedGateway: { ...def.sharedGateway, ...(parsed.sharedGateway || {}) },
        asr: { ...def.asr, ...(parsed.asr || {}) },
        director: { ...def.director, ...(parsed.director || {}) },
        imageGen: { ...def.imageGen, ...(parsed.imageGen || {}) },
        polish: { ...def.polish, ...(parsed.polish || {}) },
      };
    }
  } catch {}
  return def;
}

function calcTotalTimelineDuration(tl: TimelineState): number {
  return tl.videoClips
    .filter((c) => !c.deleted)
    .reduce((acc, c) => acc + Math.max(0.08, (c.sourceEnd - c.sourceStart) / (c.speed || 1)), 0);
}

export function App() {
  const [mode, setMode] = useState<WorkflowMode>('rough');
  const [health, setHealth] = useState<RuntimeHealth | null>(null);
  const [aiSettings, setAiSettings] = useState<AiSettings>(loadSavedAiSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [agentBridgeOpen, setAgentBridgeOpen] = useState(false);
  const [agentControlStatus, setAgentControlStatus] = useState<AgentControlStatus | null>(null);
  const isApplyingRemoteRef = useRef(false);

  const [mediaList, setMediaList] = useState<MediaItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [skippedHiddenCount, setSkippedHiddenCount] = useState(0);
  const [isScanning, setIsScanning] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isTranscriptBusy, setIsTranscriptBusy] = useState(false);
  const [isDirectorBusy, setIsDirectorBusy] = useState(false);
  const [regeneratingBrollId, setRegeneratingBrollId] = useState<string | null>(null);

  const [roughConfig, setRoughConfig] = useState<RoughCutConfig>(DEFAULT_ROUGH_CUT_CONFIG);
  const [fineConfig, setFineConfig] = useState<FineCutConfig>(createDefaultFineCutConfig);
  const [showSafeZones, setShowSafeZones] = useState(true);
  const [selectedOverlay, setSelectedOverlay] = useState<OverlayElementId | null>(null);

  // 多轨时间轴交互状态 + 撤销/重做历史栈
  const [timelineTime, setTimelineTime] = useState(0);
  const [selectedEntity, setSelectedEntity] = useState<SelectedTimelineEntity>(null);
  const [undoStack, setUndoStack] = useState<TimelineState[]>([]);
  const [redoStack, setRedoStack] = useState<TimelineState[]>([]);

  const [roughJob, setRoughJob] = useState<JobState | null>(null);
  const [fineJob, setFineJob] = useState<JobState | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const activeMedia = useMemo(
    () => mediaList.find((m) => m.id === activeId) || null,
    [mediaList, activeId]
  );

  const activeTimeline: TimelineState = useMemo(() => {
    if (activeMedia?.timeline) return activeMedia.timeline;
    return createInitialTimeline(activeMedia?.duration || 10, activeMedia?.displayName || activeMedia?.name || '主视频');
  }, [activeMedia]);

  const totalTimelineDuration = useMemo(
    () => calcTotalTimelineDuration(activeTimeline),
    [activeTimeline]
  );

  const configuredModelCount = useMemo(() => {
    const sharedOk = aiSettings.sharedGateway.enabled && Boolean(aiSettings.sharedGateway.apiKey.trim());
    const roles: ('asr' | 'director' | 'imageGen' | 'polish')[] = ['asr', 'director', 'imageGen', 'polish'];
    return roles.filter((r) => Boolean(aiSettings[r].apiKey.trim()) || (sharedOk && aiSettings[r].useShared)).length;
  }, [aiSettings]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 4200);
  };

  useEffect(() => {
    let unsub: (() => void) | null = null;
    let cancelled = false;

    fetchHealth()
      .then((h) => {
        if (cancelled) return;
        setHealth(h);
        if (h.preferredEncoder) {
          setAiSettings((prev) => ({
            ...prev,
            preferredEncoder: prev.preferredEncoder || 'auto',
          }));
        }
        if (h.ok) {
          fetchAgentControlStatus().then(setAgentControlStatus).catch(() => {});
          unsub = subscribeAgentEvents({
            onControlStatus: (st) => setAgentControlStatus(st),
            onStateUpdate: ({ state, log, controlStatus }) => {
              if (controlStatus) setAgentControlStatus(controlStatus);
              if (state) {
                isApplyingRemoteRef.current = true;
                if (state.mode) setMode(state.mode);
                if (Array.isArray(state.mediaList)) setMediaList(state.mediaList);
                if ('activeId' in state) setActiveId(state.activeId);
                if (typeof state.timelineTime === 'number') setTimelineTime(state.timelineTime);
                if (state.roughConfig) setRoughConfig(state.roughConfig);
                if (state.fineConfig) setFineConfig(state.fineConfig);
                setTimeout(() => {
                  isApplyingRemoteRef.current = false;
                }, 80);
              }
              if (log?.summary) {
                showToast(`🤖 ${log.caller || 'AI 接管'}: ${log.summary}`);
              }
            },
          });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unsub?.();
    };
  }, []);

  // 仅当本地视频引擎在线时同步状态到 workspaceStore
  useEffect(() => {
    if (!health?.ok || isApplyingRemoteRef.current) return;
    const timer = setTimeout(() => {
      syncWorkspaceToServer({
        mode,
        mediaList,
        activeId,
        timelineTime,
        roughConfig,
        fineConfig,
        aiSettings,
      }).catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [health?.ok, mode, mediaList, activeId, timelineTime, roughConfig, fineConfig, aiSettings]);

  const updateAiSettings = (next: AiSettings) => {
    setAiSettings(next);
    try {
      localStorage.setItem(AI_SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };

  const updateMediaItem = useCallback((id: string, patch: Partial<MediaItem>) => {
    setMediaList((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  /** 为素材提取时间轴抽帧缩略图与 PCM 波形 */
  const hydrateTimelineAssets = useCallback(
    async (items: MediaItem[]) => {
      for (const item of items) {
        try {
          const assets = await fetchTimelineAssets(item.path, item.id);
          updateMediaItem(item.id, {
            thumbnails: assets.thumbnails,
            waveform: assets.waveform,
          });
        } catch {
          // 抽帧失败不阻断剪辑流程
        }
      }
    },
    [updateMediaItem]
  );

  /** 带撤销栈的时间轴更新器 */
  const commitTimeline = useCallback(
    (updater: (cur: TimelineState) => TimelineState, recordHistory = true) => {
      if (!activeMedia) return;
      const curTl = activeMedia.timeline || createInitialTimeline(activeMedia.duration, activeMedia.displayName || activeMedia.name);
      const nextTl = updater(curTl);
      if (recordHistory) {
        setUndoStack((prev) => [...prev.slice(-29), curTl]);
        setRedoStack([]);
      }
      updateMediaItem(activeMedia.id, { timeline: nextTl });
    },
    [activeMedia, updateMediaItem]
  );

  const handleUndo = useCallback(() => {
    if (!activeMedia || undoStack.length === 0) return;
    const prevTl = undoStack[undoStack.length - 1];
    const curTl = activeMedia.timeline || createInitialTimeline(activeMedia.duration, activeMedia.name);
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, curTl]);
    updateMediaItem(activeMedia.id, { timeline: prevTl });
  }, [activeMedia, undoStack, updateMediaItem]);

  const handleRedo = useCallback(() => {
    if (!activeMedia || redoStack.length === 0) return;
    const nextTl = redoStack[redoStack.length - 1];
    const curTl = activeMedia.timeline || createInitialTimeline(activeMedia.duration, activeMedia.name);
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, curTl]);
    updateMediaItem(activeMedia.id, { timeline: nextTl });
  }, [activeMedia, redoStack, updateMediaItem]);

  /** 在播放头位置分割 V1 主视频片段（支持剪映 Ctrl+B 一刀切开） */
  const handleSplitAtPlayhead = useCallback(() => {
    if (!activeMedia || activeTimeline.tracks.v1.locked) return;
    let cursor = 0;
    let splitDone = false;
    const nextClips: VideoTrackClip[] = [];

    for (const c of activeTimeline.videoClips) {
      if (c.deleted) {
        nextClips.push(c);
        continue;
      }
      const dur = Math.max(0.08, (c.sourceEnd - c.sourceStart) / (c.speed || 1));
      const tlStart = cursor;
      const tlEnd = cursor + dur;
      cursor = tlEnd;

      if (!splitDone && timelineTime > tlStart + 0.12 && timelineTime < tlEnd - 0.12) {
        const srcSplit = Number((c.sourceStart + (timelineTime - tlStart) * (c.speed || 1)).toFixed(3));
        nextClips.push({
          ...c,
          id: `${c.id}_a_${Date.now().toString(36).slice(-3)}`,
          sourceEnd: srcSplit,
        });
        nextClips.push({
          ...c,
          id: `${c.id}_b_${Date.now().toString(36).slice(-3)}`,
          sourceStart: srcSplit,
        });
        splitDone = true;
      } else {
        nextClips.push(c);
      }
    }

    if (splitDone) {
      commitTimeline((tl) => ({ ...tl, videoClips: nextClips }));
      showToast('已在播放头处分割片段');
    }
  }, [activeMedia, activeTimeline, timelineTime, commitTimeline]);

  /** 向左 / 向右裁剪播放头所在 V1 片段 */
  const handleTrimSideAtPlayhead = useCallback(
    (side: 'left' | 'right') => {
      if (!activeMedia || activeTimeline.tracks.v1.locked) return;
      let cursor = 0;
      let changed = false;
      const nextClips = activeTimeline.videoClips.map((c) => {
        if (c.deleted) return c;
        const dur = Math.max(0.08, (c.sourceEnd - c.sourceStart) / (c.speed || 1));
        const tlStart = cursor;
        const tlEnd = cursor + dur;
        cursor = tlEnd;
        if (timelineTime > tlStart + 0.08 && timelineTime < tlEnd - 0.08) {
          const srcPos = Number((c.sourceStart + (timelineTime - tlStart) * (c.speed || 1)).toFixed(3));
          changed = true;
          if (side === 'left') {
            return { ...c, sourceStart: srcPos };
          }
          return { ...c, sourceEnd: srcPos };
        }
        return c;
      });
      if (changed) {
        commitTimeline((tl) => ({ ...tl, videoClips: nextClips }));
        showToast(side === 'left' ? '已裁剪播放头左侧多余内容' : '已裁剪播放头右侧多余内容');
      }
    },
    [activeMedia, activeTimeline, timelineTime, commitTimeline]
  );

  /** 删除时间轴选中元素（V1 片段 / V2 B-roll / T1 字幕） */
  const handleDeleteSelected = useCallback(() => {
    if (!activeMedia || !selectedEntity) return;
    if (selectedEntity.track === 'v1') {
      const aliveCount = activeTimeline.videoClips.filter((c) => !c.deleted).length;
      if (aliveCount <= 1) {
        showToast('主视频轨至少保留一段画面');
        return;
      }
      commitTimeline((tl) => ({
        ...tl,
        videoClips: tl.videoClips.filter((c) => c.id !== selectedEntity.id),
      }));
    } else if (selectedEntity.track === 'v2') {
      commitTimeline((tl) => ({
        ...tl,
        brollClips: tl.brollClips.filter((b) => b.id !== selectedEntity.id),
      }));
    } else if (selectedEntity.track === 't1' && activeMedia.transcript) {
      updateMediaItem(activeMedia.id, {
        transcript: activeMedia.transcript.map((s) =>
          s.id === selectedEntity.id ? { ...s, isNg: true } : s
        ),
      });
    }
    setSelectedEntity(null);
  }, [activeMedia, selectedEntity, activeTimeline, commitTimeline, updateMediaItem]);

  /** 键盘快捷键（Ctrl+B 分割、Ctrl+Z 撤销、Ctrl+Y 重做、Delete 删除） */
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedEntity) {
          e.preventDefault();
          handleDeleteSelected();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSplitAtPlayhead, handleUndo, handleRedo, handleDeleteSelected, selectedEntity]);

  /** 扫描本地文件/目录 */
  const handleScanPath = async (dirPath: string) => {
    setIsScanning(true);
    try {
      const res = await scanMediaDirectory(dirPath);
      setSkippedHiddenCount((c) => c + (res.skippedHidden?.length || 0));
      const nextItems: MediaItem[] = (res.items || []).map((it) => ({
        ...it,
        status: 'pending',
        timeline: createInitialTimeline(it.duration, it.name),
      }));
      if (nextItems.length === 0) {
        showToast('未在该路径下发现可用视频文件（已自动忽略隐藏文件）');
        return;
      }
      setMediaList((prev) => {
        const existingPaths = new Set(prev.map((x) => x.path));
        const merged = [...prev];
        for (const n of nextItems) {
          if (!existingPaths.has(n.path)) merged.push(n);
        }
        return merged;
      });
      setActiveId((cur) => cur || nextItems[0].id);
      setTimelineTime(0);
      showToast(`已导入 ${nextItems.length} 条视频，自动过滤 ${res.skippedHidden?.length || 0} 个隐藏文件`);
      hydrateTimelineAssets(nextItems);
    } catch (err: any) {
      showToast(err?.message || '扫描目录失败');
    } finally {
      setIsScanning(false);
    }
  };

  /** 拖拽/选择上传多条视频 */
  const handleUploadVideos = async (files: File[]) => {
    setIsScanning(true);
    try {
      const res = await uploadMediaFiles(files, 'video');
      setSkippedHiddenCount((c) => c + (res.skipped?.length || 0));
      const nextItems: MediaItem[] = (res.items || []).map((it) => ({
        ...it,
        status: 'pending',
        timeline: createInitialTimeline(it.duration, it.displayName || it.name),
      }));
      if (nextItems.length === 0) {
        showToast('未导入有效视频文件');
        return;
      }
      setMediaList((prev) => [...prev, ...nextItems]);
      setActiveId((cur) => cur || nextItems[0].id);
      setTimelineTime(0);
      showToast(`成功载入 ${nextItems.length} 条视频素材，正在抽帧生成时间轴波形...`);
      hydrateTimelineAssets(nextItems);
    } catch (err: any) {
      showToast(err?.message || '上传失败');
    } finally {
      setIsScanning(false);
    }
  };

  /** 分析气口并同步生成对应 V1 时间轴切分片段 */
  const analyzeSingleMedia = async (item: MediaItem, overrideTranscript?: TranscriptSegment[]) => {
    const segs = overrideTranscript ?? item.transcript ?? [];
    const excludedRanges =
      roughConfig.depthMode === 'silence_and_ng'
        ? segs.filter((s) => s.isNg).map((s) => ({ start: s.start, end: s.end, reason: 'ng_cut' }))
        : [];

    const res = await analyzeRoughCut({
      filePath: item.path,
      noiseDb: roughConfig.noiseDb,
      minSilenceSec: roughConfig.minSilenceSec,
      keepGapSec: roughConfig.keepGapSec,
      trimEdges: roughConfig.trimEdges,
      excludedRanges,
    });

    const syncedV1Clips: VideoTrackClip[] = (res.keepSegments || []).map((k, idx) => ({
      id: `rc_seg_${idx + 1}`,
      label: `片段 ${idx + 1}`,
      sourceStart: k.start,
      sourceEnd: k.end,
      speed: 1,
      muted: false,
    }));

    const baseTl = item.timeline || createInitialTimeline(item.duration, item.name);
    updateMediaItem(item.id, {
      status: 'analyzed',
      silences: res.silences,
      keepSegments: res.keepSegments,
      removedSegments: res.removedSegments,
      estimatedDuration: res.estimatedDuration,
      savedDuration: res.savedDuration,
      timeline: {
        ...baseTl,
        videoClips: syncedV1Clips.length > 0 ? syncedV1Clips : baseTl.videoClips,
      },
    });
  };

  const handleAnalyzeAll = async () => {
    const targets = mediaList.filter((m) => !m.skip);
    if (!targets.length) return;
    setIsAnalyzing(true);
    try {
      for (const item of targets) {
        await analyzeSingleMedia(item);
      }
      showToast(`已完成 ${targets.length} 条视频的气口分析并同步至多轨时间轴`);
    } catch (err: any) {
      showToast(err?.message || '气口分析报错');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const launchRoughExport = async (itemsToExport: MediaItem[], batchSize: number) => {
    if (!itemsToExport.length) return;
    setIsAnalyzing(true);
    const preparedTasks = [];
    try {
      for (const item of itemsToExport) {
        let keepSegs = item.keepSegments;
        if (!keepSegs || keepSegs.length === 0) {
          const excluded =
            roughConfig.depthMode === 'silence_and_ng'
              ? (item.transcript || []).filter((s) => s.isNg).map((s) => ({ start: s.start, end: s.end }))
              : [];
          const analyzed = await analyzeRoughCut({
            filePath: item.path,
            noiseDb: roughConfig.noiseDb,
            minSilenceSec: roughConfig.minSilenceSec,
            keepGapSec: roughConfig.keepGapSec,
            trimEdges: roughConfig.trimEdges,
            excludedRanges: excluded,
          });
          keepSegs = analyzed.keepSegments;
          updateMediaItem(item.id, {
            status: 'exporting',
            silences: analyzed.silences,
            keepSegments: analyzed.keepSegments,
            removedSegments: analyzed.removedSegments,
            estimatedDuration: analyzed.estimatedDuration,
            savedDuration: analyzed.savedDuration,
          });
        } else {
          updateMediaItem(item.id, { status: 'exporting' });
        }
        preparedTasks.push({
          id: item.id,
          filePath: item.path,
          displayName: item.displayName || item.name,
          keepSegments: keepSegs,
          hasAudio: item.hasAudio,
          originalDuration: item.duration,
        });
      }
    } finally {
      setIsAnalyzing(false);
    }

    const { jobId } = await startRoughCutExport({
      tasks: preparedTasks,
      outputDir: roughConfig.outputDir,
      denoiseStrength: roughConfig.denoiseStrength,
      audioSmooth: roughConfig.audioSmooth,
      preferredEncoder:
        aiSettings.preferredEncoder && aiSettings.preferredEncoder !== 'auto'
          ? aiSettings.preferredEncoder
          : health?.preferredEncoder || 'auto',
      resolutionCap: roughConfig.resolutionCap,
      batchSize,
    });

    subscribeJobEvents(jobId, (job) => {
      setRoughJob(job);
      if (job.status === 'done' || job.status === 'error') {
        const resList = job.result?.results || [];
        const failList = job.result?.failures || [];
        resList.forEach((r: any) => {
          updateMediaItem(r.id, {
            status: 'done',
            roughOutputPath: r.outputPath,
            roughOutputDuration: r.outputDuration,
          });
        });
        failList.forEach((f: any) => {
          updateMediaItem(f.id, { status: 'error', errorMessage: f.error });
        });
      }
    });
  };

  const handleExportTrial = () => {
    const candidates = mediaList.filter((m) => !m.skip);
    if (!candidates.length) return;
    const shortest = [...candidates].sort((a, b) => a.duration - b.duration)[0];
    launchRoughExport([shortest], 1);
  };

  const handleExportBatch = () => {
    const candidates = mediaList.filter((m) => !m.skip);
    launchRoughExport(candidates, roughConfig.batchSize);
  };

  const handleSendToFineCut = async (item: MediaItem) => {
    if (!item.roughOutputPath) return;
    try {
      const scanRes = await scanMediaDirectory(item.roughOutputPath);
      const probed = scanRes.items?.[0];
      if (probed) {
        const fineItem: MediaItem = {
          ...probed,
          displayName: `${item.displayName || item.name} (粗剪成片)`,
          status: 'pending',
          transcript: item.transcript?.filter((s) => !s.isNg) || [],
          timeline: createInitialTimeline(probed.duration, `${item.name} (粗剪)`),
        };
        setMediaList((prev) => [fineItem, ...prev.filter((x) => x.path !== fineItem.path)]);
        setActiveId(fineItem.id);
        setTimelineTime(0);
        hydrateTimelineAssets([fineItem]);
      }
      setMode('fine');
      showToast('已将粗剪成品送入 AI 多轨精剪工作台');
    } catch {
      setMode('fine');
    }
  };

  /** 逐字稿与多模型联动 */
  const handleTranscribe = async () => {
    if (!activeMedia) return;
    setIsTranscriptBusy(true);
    try {
      const res = await transcribeMedia({ filePath: activeMedia.path, aiConfig: aiSettings });
      updateMediaItem(activeMedia.id, { transcript: res.segments });
      showToast(`ASR 语音转写完成，共 ${res.segments.length} 句`);
    } catch (err: any) {
      showToast(err?.message || '转写失败');
    } finally {
      setIsTranscriptBusy(false);
    }
  };

  const handleImportSrt = async (srtText: string) => {
    if (!activeMedia) return;
    const res = await transcribeMedia({ srtText });
    updateMediaItem(activeMedia.id, { transcript: res.segments });
    showToast(`已导入 ${res.segments.length} 条 SRT 字幕并铺上时间轴 T1 轨`);
  };

  const handleLoadDemoTranscript = () => {
    if (!activeMedia) return;
    const dur = Math.max(4, totalTimelineDuration || activeMedia.duration || 12);
    const step = Number((dur / 4).toFixed(2));
    const demo: TranscriptSegment[] = [
      { id: 'demo_1', start: 0, end: step, text: '三二一，开始', isNg: false },
      { id: 'demo_2', start: step, end: step * 2, text: '90%的短视频创作者都忽略了这个效率工具', isNg: false },
      { id: 'demo_3', start: step * 2, end: step * 3, text: '以前剪一条口播要花3小时手动去气口', isNg: false },
      { id: 'demo_4', start: step * 3, end: dur, text: '现在用多模型工作台5分钟直接出大片', isNg: false },
    ];
    updateMediaItem(activeMedia.id, { transcript: demo });
    showToast('已生成示例逐字稿，可点击「一键 AI 导演策划并生成 B-roll」体验完整流程');
  };

  const handleDetectNg = async () => {
    if (!activeMedia?.transcript?.length) return;
    setIsTranscriptBusy(true);
    try {
      const res = await detectNgInTranscript({ segments: activeMedia.transcript, aiConfig: aiSettings });
      const ngSet = new Set(res.ngIds || []);
      const updated = activeMedia.transcript.map((s) => ({
        ...s,
        isNg: ngSet.has(s.id),
        ngReason: res.reasons?.[s.id] || s.ngReason,
      }));
      updateMediaItem(activeMedia.id, { transcript: updated });
      await analyzeSingleMedia(activeMedia, updated);
      showToast(`已标记 ${ngSet.size} 条口误/NG 废条（${res.mode === 'ai' ? `导演模型 ${res.modelUsed}` : '本地规则'}）`);
    } catch (err: any) {
      showToast(err?.message || 'NG 检测失败');
    } finally {
      setIsTranscriptBusy(false);
    }
  };

  const handleToggleNg = async (segId: string) => {
    if (!activeMedia?.transcript) return;
    const updated = activeMedia.transcript.map((s) =>
      s.id === segId ? { ...s, isNg: !s.isNg } : s
    );
    updateMediaItem(activeMedia.id, { transcript: updated });
    if (roughConfig.depthMode === 'silence_and_ng') {
      await analyzeSingleMedia(activeMedia, updated);
    }
  };

  const handleAnalyzeHighlights = async () => {
    if (!activeMedia) return;
    setIsTranscriptBusy(true);
    try {
      const res = await analyzeFineCutHighlights({
        segments: activeMedia.transcript || [],
        totalDuration: totalTimelineDuration || activeMedia.duration,
        aiConfig: aiSettings,
      });
      updateMediaItem(activeMedia.id, {
        highlights: (res.clips || []).map((c: any, idx: number) => ({
          ...c,
          selected: idx === 0,
        })),
      });
      showToast(`AutoClip 已识别 ${res.clips?.length || 0} 条高光切片`);
    } catch (err: any) {
      showToast(err?.message || '高光分析失败');
    } finally {
      setIsTranscriptBusy(false);
    }
  };

  const handleAutoKeywords = async () => {
    if (!activeMedia?.transcript?.length) return;
    setIsTranscriptBusy(true);
    try {
      const res = await extractFineCutKeywords({
        segments: activeMedia.transcript,
        aiConfig: aiSettings,
      });
      setFineConfig((prev) => ({ ...prev, highlightWords: res.keywords || [] }));
      showToast(`已提取 ${(res.keywords || []).length} 个 1.3× 高亮关键词`);
    } catch (err: any) {
      showToast(err?.message || '关键词提取失败');
    } finally {
      setIsTranscriptBusy(false);
    }
  };

  /** V2.0 核心：多模型 AI 总导演策划 + 生图模型批量产出 B-roll 上轨 */
  const handleRunAiDirector = async () => {
    if (!activeMedia) return;
    setIsDirectorBusy(true);
    try {
      let segs = activeMedia.transcript || [];
      if (segs.length === 0) {
        // 若尚无逐字稿：配置了 ASR Key 则先自动转写，否则自动填充示例稿以便立即体验
        const asrKey = aiSettings.asr.apiKey.trim() || (aiSettings.sharedGateway.enabled && aiSettings.asr.useShared ? aiSettings.sharedGateway.apiKey.trim() : '');
        if (asrKey) {
          showToast('① ASR 模型正在转写音频...');
          const tr = await transcribeMedia({ filePath: activeMedia.path, aiConfig: aiSettings });
          segs = tr.segments;
          updateMediaItem(activeMedia.id, { transcript: segs });
        } else {
          const dur = Math.max(4, totalTimelineDuration || activeMedia.duration || 12);
          const step = Number((dur / 4).toFixed(2));
          segs = [
            { id: 'auto_1', start: 0, end: step, text: '真正拉开差距的从来不是工作时长', isNg: false },
            { id: 'auto_2', start: step, end: step * 2, text: '90%的创作者都忽略了多模型协作效率', isNg: false },
            { id: 'auto_3', start: step * 2, end: step * 3, text: '让导演模型策划分镜，生图模型配齐画面', isNg: false },
            { id: 'auto_4', start: step * 3, end: dur, text: '一条高级感口播成片效率直接翻倍', isNg: false },
          ];
          updateMediaItem(activeMedia.id, { transcript: segs });
        }
      }

      showToast('② 剪辑总导演模型正在策划分镜与 B-roll...');
      const plan = await requestDirectorPlan({
        segments: segs,
        totalDuration: totalTimelineDuration || activeMedia.duration,
        visualStyle: fineConfig.visualStyle,
        targetAspect: fineConfig.targetAspect,
        aiConfig: aiSettings,
      });

      setFineConfig((prev) => ({
        ...prev,
        showTitle: Boolean(plan.titleText) || prev.showTitle,
        titleText: plan.titleText || prev.titleText,
        showHook: Boolean(plan.hookText),
        hookText: plan.hookText || prev.hookText,
        highlightWords: plan.highlightWords?.length ? plan.highlightWords : prev.highlightWords,
      }));

      if (plan.brollPlans?.length > 0) {
        showToast(`③ 生图模型正在并行生成 ${plan.brollPlans.length} 组高级感 B-roll...`);
        const genRes = await generateBrollBatch({
          plans: plan.brollPlans,
          visualStyle: fineConfig.visualStyle,
          targetAspect: fineConfig.targetAspect,
          aiConfig: aiSettings,
        });

        commitTimeline((tl) => ({
          ...tl,
          brollClips: genRes.items || [],
        }));

        if (genRes.items?.[0]) {
          setTimelineTime(genRes.items[0].start);
          setSelectedEntity({ track: 'v2', id: genRes.items[0].id });
          setSelectedOverlay('brollPip');
        }
        showToast(`导演策划与 ${(genRes.items || []).length} 条 B-roll 已自动铺上时间轴 V2 轨！`);
      }
    } catch (err: any) {
      showToast(err?.message || 'AI 导演策划失败');
    } finally {
      setIsDirectorBusy(false);
    }
  };

  /** 单张重绘 B-roll */
  const handleRegenerateBroll = async (clip: BrollTrackClip) => {
    setRegeneratingBrollId(clip.id);
    try {
      const res = await generateBrollBatch({
        plans: [clip],
        visualStyle: fineConfig.visualStyle,
        targetAspect: fineConfig.targetAspect,
        aiConfig: aiSettings,
      });
      const updated = res.items?.[0];
      if (updated) {
        commitTimeline((tl) => ({
          ...tl,
          brollClips: tl.brollClips.map((b) => (b.id === clip.id ? { ...updated, layout: b.layout } : b)),
        }));
        showToast(`已重绘 B-roll「${clip.label}」`);
      }
    } catch (err: any) {
      showToast(err?.message || '重绘失败');
    } finally {
      setRegeneratingBrollId(null);
    }
  };

  /** 画布元素位置与大小调整 */
  const handleUpdateOverlayBox = (id: OverlayElementId, patch: Partial<OverlayBoxTransform>) => {
    setFineConfig((prev) => ({
      ...prev,
      overlayLayout: {
        ...prev.overlayLayout,
        [id]: {
          ...prev.overlayLayout[id],
          ...patch,
        },
      },
    }));
  };

  const handleUpdateActiveBrollLayout = (brollId: string, patch: Partial<OverlayBoxTransform>) => {
    commitTimeline(
      (tl) => ({
        ...tl,
        brollClips: tl.brollClips.map((b) =>
          b.id === brollId ? { ...b, layout: { ...b.layout, ...patch } } : b
        ),
      }),
      false
    );
  };

  const handleResetOverlayLayout = (id?: OverlayElementId) => {
    const defaults = createDefaultOverlayLayout(fineConfig.targetAspect);
    if (id) {
      handleUpdateOverlayBox(id, defaults[id]);
    } else {
      setFineConfig((prev) => ({ ...prev, overlayLayout: defaults }));
    }
  };

  const handleAspectChange = (aspect: AspectRatioTarget) => {
    setFineConfig((prev) => ({
      ...prev,
      targetAspect: aspect,
      overlayLayout: createDefaultOverlayLayout(aspect),
    }));
  };

  const handleUploadBroll = async (file: File) => {
    try {
      const res = await uploadMediaFiles([file], 'any');
      const uploaded = res.items?.[0];
      if (uploaded) {
        const start = Number(Math.min(Math.max(0, totalTimelineDuration - 2), timelineTime).toFixed(2));
        const end = Number(Math.min(totalTimelineDuration || 10, start + 3.2).toFixed(2));
        const newClip: BrollTrackClip = {
          id: `broll_up_${Date.now().toString(36)}`,
          label: uploaded.name.replace(/\.[^.]+$/, ''),
          path: uploaded.path,
          fileName: uploaded.name,
          start,
          end,
          displayMode: 'pip',
          visualType: 'uploaded',
          source: 'uploaded',
          kenBurns: true,
          layout: { ...fineConfig.overlayLayout.brollPip },
          status: 'ready',
        };
        commitTimeline((tl) => ({
          ...tl,
          brollClips: [...tl.brollClips, newClip],
        }));
        setSelectedEntity({ track: 'v2', id: newClip.id });
        setSelectedOverlay('brollPip');
        showToast('B-roll 已添加到 V2 轨道，可在画布直接拖拽位置与大小');
      }
    } catch (err: any) {
      showToast(err?.message || 'B-roll 上传失败');
    }
  };

  const handleUploadBgm = async (file: File) => {
    try {
      const res = await uploadMediaFiles([file], 'audio');
      const uploaded = res.items?.[0];
      if (uploaded) {
        setFineConfig((prev) => ({
          ...prev,
          bgmPath: uploaded.path,
          bgmName: uploaded.name,
        }));
        showToast('BGM 已挂载到 A1 轨道，默认开启人声自动闪避');
      }
    } catch (err: any) {
      showToast(err?.message || 'BGM 上传失败');
    }
  };

  const handleApplyFinePreset = (preset: GitHubWorkflowPreset) => {
    setFineConfig((prev) => ({
      ...prev,
      ...preset.patch,
      overlayLayout: createDefaultOverlayLayout(preset.patch.targetAspect || prev.targetAspect),
    }));
    showToast(`已套用「${preset.name}」精剪工作流预设`);
  };

  const handleExportFineCut = async () => {
    if (!activeMedia) return;
    const selectedClips = (activeMedia.highlights || []).filter((c) => c.selected);
    const { jobId } = await startFineCutExport({
      filePath: activeMedia.path,
      displayName: activeMedia.displayName || activeMedia.name,
      outputDir: fineConfig.outputDir,
      clips: selectedClips,
      timeline: activeTimeline,
      config: fineConfig,
      subtitles: (activeMedia.transcript || []).filter((s) => !s.isNg),
      preferredEncoder:
        aiSettings.preferredEncoder && aiSettings.preferredEncoder !== 'auto'
          ? aiSettings.preferredEncoder
          : health?.preferredEncoder || 'auto',
    });

    subscribeJobEvents(jobId, (job) => {
      setFineJob(job);
    });
  };

  const activeBrollId = selectedEntity?.track === 'v2' ? selectedEntity.id : null;

  return (
    <div className="h-screen w-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden">
      <TopBar
        mode={mode}
        onModeChange={setMode}
        targetAspect={fineConfig.targetAspect}
        onAspectChange={handleAspectChange}
        showSafeZones={showSafeZones}
        onToggleSafeZones={() => setShowSafeZones((v) => !v)}
        health={health}
        configuredModelCount={configuredModelCount}
        agentControlEnabled={agentControlStatus?.controlEnabled !== false}
        agentComputeMode={agentControlStatus?.computeMode || 'desktop_cloud'}
        onCopyTakeoverPrompt={() => {
          const copyPromise = health?.ok
            ? fetchTakeoverPrompt('all')
                .then((res) => res.prompt)
                .catch(() => buildStaticTakeoverPrompt('all'))
            : Promise.resolve(buildStaticTakeoverPrompt('all'));
          copyPromise
            .then((text) => navigator.clipboard.writeText(text))
            .then(() => showToast('已复制大模型接管口令！直接粘贴发给 Antigravity / GPT / Claude 即可接管'))
            .catch(() => showToast('复制口令失败，请点击「AI 接管就绪」手动复制'));
        }}
        onOpenAgentBridge={() => setAgentBridgeOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {toastMsg && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-zinc-900/95 border border-amber-400/50 text-amber-200 text-xs font-semibold shadow-2xl">
          {toastMsg}
        </div>
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <LeftMediaPanel
          mode={mode}
          mediaList={mediaList}
          activeId={activeId}
          skippedHiddenCount={skippedHiddenCount}
          isScanning={isScanning}
          onScanPath={handleScanPath}
          onUploadVideos={handleUploadVideos}
          onSelectMedia={(id) => {
            setActiveId(id);
            setTimelineTime(0);
            setSelectedEntity(null);
          }}
          onToggleSkip={(id) => {
            const target = mediaList.find((m) => m.id === id);
            if (target) updateMediaItem(id, { skip: !target.skip });
          }}
          onRemoveMedia={(id) => {
            setMediaList((prev) => prev.filter((m) => m.id !== id));
            if (activeId === id) setActiveId(null);
          }}
          onSendToFineCut={handleSendToFineCut}
          onApplyFinePreset={handleApplyFinePreset}
        />

        <CenterStage
          mode={mode}
          media={activeMedia}
          timeline={activeTimeline}
          timelineTime={timelineTime}
          totalTimelineDuration={totalTimelineDuration}
          activeBrollId={activeBrollId}
          fineConfig={fineConfig}
          showSafeZones={showSafeZones}
          selectedOverlay={selectedOverlay}
          onTimelineTimeChange={setTimelineTime}
          onSelectOverlay={setSelectedOverlay}
          onUpdateOverlayBox={handleUpdateOverlayBox}
          onUpdateActiveBrollLayout={handleUpdateActiveBrollLayout}
          onResetOverlayLayout={handleResetOverlayLayout}
          timelinePanel={
            <TimelineWorkspace
              media={activeMedia}
              timeline={activeTimeline}
              timelineTime={timelineTime}
              totalTimelineDuration={totalTimelineDuration}
              selectedEntity={selectedEntity}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              bgmName={fineConfig.bgmName}
              onSeekTimeline={setTimelineTime}
              onSelectEntity={(ent) => {
                setSelectedEntity(ent);
                if (ent?.track === 'v2') setSelectedOverlay('brollPip');
                if (ent?.track === 't1') setSelectedOverlay('subtitle');
              }}
              onSplitAtPlayhead={handleSplitAtPlayhead}
              onTrimSideAtPlayhead={handleTrimSideAtPlayhead}
              onDeleteSelected={handleDeleteSelected}
              onChangeVideoClipSpeed={(clipId, speed) => {
                commitTimeline((tl) => ({
                  ...tl,
                  videoClips: tl.videoClips.map((c) => (c.id === clipId ? { ...c, speed } : c)),
                }));
              }}
              onToggleTrackControl={(track, field) => {
                commitTimeline(
                  (tl) => ({
                    ...tl,
                    tracks: {
                      ...tl.tracks,
                      [track]: { ...tl.tracks[track], [field]: !tl.tracks[track][field] },
                    },
                  }),
                  false
                );
              }}
              onUpdateBrollTiming={(brollId, start, end) => {
                commitTimeline(
                  (tl) => ({
                    ...tl,
                    brollClips: tl.brollClips.map((b) =>
                      b.id === brollId ? { ...b, start, end } : b
                    ),
                  }),
                  false
                );
              }}
              onUpdateSubtitleTiming={(segId, start, end) => {
                if (!activeMedia?.transcript) return;
                updateMediaItem(activeMedia.id, {
                  transcript: activeMedia.transcript.map((s) =>
                    s.id === segId ? { ...s, start, end } : s
                  ),
                });
              }}
              onUpdateBgmOffset={(offsetSec) => {
                commitTimeline((tl) => ({ ...tl, bgmOffsetSec: offsetSec }), false);
              }}
              onUndo={handleUndo}
              onRedo={handleRedo}
            />
          }
          transcriptPanel={
            <TranscriptEditor
              mode={mode}
              media={activeMedia}
              highlightWords={fineConfig.highlightWords}
              isBusy={isTranscriptBusy}
              onTranscribe={handleTranscribe}
              onImportSrt={handleImportSrt}
              onLoadDemoTranscript={handleLoadDemoTranscript}
              onDetectNg={handleDetectNg}
              onToggleNg={handleToggleNg}
              onUpdateSegmentText={(segId, text) => {
                if (!activeMedia?.transcript) return;
                updateMediaItem(activeMedia.id, {
                  transcript: activeMedia.transcript.map((s) =>
                    s.id === segId ? { ...s, text } : s
                  ),
                });
              }}
              onAnalyzeHighlights={handleAnalyzeHighlights}
              onToggleHighlightSelect={(clipId) => {
                if (!activeMedia?.highlights) return;
                updateMediaItem(activeMedia.id, {
                  highlights: activeMedia.highlights.map((c) =>
                    c.id === clipId ? { ...c, selected: !c.selected } : c
                  ),
                });
              }}
              onAutoKeywords={handleAutoKeywords}
              onUpdateHighlightWords={(words) =>
                setFineConfig((prev) => ({ ...prev, highlightWords: words }))
              }
            />
          }
        />

        {mode === 'rough' ? (
          <RoughCutPanel
            config={roughConfig}
            onChange={(patch) => setRoughConfig((prev) => ({ ...prev, ...patch }))}
            mediaList={mediaList}
            isAnalyzing={isAnalyzing}
            activeJob={roughJob}
            onAnalyzeAll={handleAnalyzeAll}
            onExportTrial={handleExportTrial}
            onExportBatch={handleExportBatch}
          />
        ) : (
          <FineCutPanel
            config={fineConfig}
            onChange={(patch) => setFineConfig((prev) => ({ ...prev, ...patch }))}
            media={activeMedia}
            brollClips={activeTimeline.brollClips}
            hasBuiltinDynamicBg={Boolean(health?.hasBuiltinDynamicBg)}
            isDirectorBusy={isDirectorBusy}
            regeneratingBrollId={regeneratingBrollId}
            onRunAiDirector={handleRunAiDirector}
            onRegenerateBroll={handleRegenerateBroll}
            onToggleBrollDisplayMode={(clipId) => {
              commitTimeline((tl) => ({
                ...tl,
                brollClips: tl.brollClips.map((b) =>
                  b.id === clipId
                    ? { ...b, displayMode: b.displayMode === 'fullscreen' ? 'pip' : 'fullscreen' }
                    : b
                ),
              }));
            }}
            onFocusBrollOnStage={(clip) => {
              setTimelineTime(Number(((clip.start + clip.end) / 2).toFixed(2)));
              setSelectedEntity({ track: 'v2', id: clip.id });
              setSelectedOverlay('brollPip');
            }}
            onDeleteBroll={(clipId) => {
              commitTimeline((tl) => ({
                ...tl,
                brollClips: tl.brollClips.filter((b) => b.id !== clipId),
              }));
            }}
            onUploadBroll={handleUploadBroll}
            onUploadBgm={handleUploadBgm}
            onSelectOverlay={setSelectedOverlay}
            activeJob={fineJob}
            onExportFineCut={handleExportFineCut}
          />
        )}
      </div>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={aiSettings}
        onChange={updateAiSettings}
        health={health}
      />

      <AgentBridgeModal
        open={agentBridgeOpen}
        onClose={() => setAgentBridgeOpen(false)}
        controlStatus={agentControlStatus}
        onToggleControl={(enabled) => {
          updateAgentControlSettings({ controlEnabled: enabled })
            .then(setAgentControlStatus)
            .catch(() => {});
        }}
        onChangeComputeMode={(computeMode) => {
          updateAgentControlSettings({ computeMode })
            .then((st) => {
              setAgentControlStatus(st);
              showToast(
                computeMode === 'desktop_cloud'
                  ? '已切换为「桌面 AI 云端算力主导」模式'
                  : '已切换为「工作台自带 API 协同」模式'
              );
            })
            .catch(() => {});
        }}
        onSaveToken={(token) => {
          updateAgentControlSettings({ authToken: token })
            .then((st) => {
              setAgentControlStatus(st);
              showToast(st.hasToken ? '已启用接管密钥校验' : '已切换为本机免密接管');
            })
            .catch(() => {});
        }}
      />
    </div>
  );
}

export default App;
