import path from 'node:path';
import {
  detectNgSegments,
  planDirectorStoryboard,
  resolveRoleConfig,
  transcribeWithWhisper,
} from './aiClient.mjs';
import { parseSrtContent } from './assGenerator.mjs';
import { generateBrollAsset } from './brollGenerator.mjs';
import { resolveOutputFilePath, runFineCutPipeline, runRoughCutPipeline } from './ffmpegPipeline.mjs';
import { detectRuntimeCapabilities, scanMediaPath } from './ffprobe.mjs';
import { buildKeepSegments, detectSilenceIntervals } from './silence.mjs';
import { extractTimelineAssets } from './timelineThumbnails.mjs';
import { defaultOverlayLayout, workspaceStore } from './workspaceStore.mjs';

/**
 * 开放给所有桌面 AI 模型（MCP / GPT Function Calling / OpenAPI / 脚本）的统一剪辑接管工具集
 */
export const AGENT_TOOL_DEFINITIONS = [
  {
    name: 'studio_get_state',
    description: '获取鹤诗短视频剪辑工作台当前的完整状态快照，包括已导入素材列表、当前选中视频、逐字稿、V1/V2/T1/A1 多轨时间轴、画布排版坐标及精剪包装参数。',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'studio_import_media',
    description: '扫描并导入本地视频文件或文件夹到工作台（自动过滤 macOS ._* 隐藏文件并抽取缩略图与波形），也可按 mediaId 或文件名切换当前编辑的视频。',
    inputSchema: {
      type: 'object',
      properties: {
        targetPath: { type: 'string', description: '本地视频文件或文件夹绝对路径' },
        selectMediaId: { type: 'string', description: '要切换激活的已有素材 ID' },
        selectFileName: { type: 'string', description: '要切换激活的已有素材文件名（模糊匹配）' },
      },
    },
  },
  {
    name: 'studio_set_mode',
    description: '切换工作台主工作流模式（rough=批量粗剪，fine=多轨精剪+AI导演）以及目标输出画幅。',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['rough', 'fine'], description: '工作流模式' },
        targetAspect: { type: 'string', enum: ['9:16', '3:4', '16:9', 'original'], description: '目标画幅比例' },
        visualStyle: {
          type: 'string',
          enum: ['black-gold', 'cyber-hud', 'editorial-minimal', 'documentary-film'],
          description: '高级感视觉美学风格',
        },
      },
    },
  },
  {
    name: 'studio_run_rough_cut_analyze',
    description: '对当前视频执行波形静音气口检测与 NG 删除规划，并将保留片段同步映射到时间轴 V1 主视频轨。',
    inputSchema: {
      type: 'object',
      properties: {
        noiseDb: { type: 'number', description: '静音阈值（dB），默认 -32' },
        minSilenceSec: { type: 'number', description: '触发裁剪的最短停顿（秒），默认 0.35' },
        keepGapSec: { type: 'number', description: '保留自然呼吸间隔（秒），默认 0.25' },
        trimEdges: { type: 'boolean', description: '是否裁掉片头片尾纯静音，默认 true' },
        depthMode: { type: 'string', enum: ['silence_and_ng', 'silence_only'], description: '粗剪深度模式' },
        syncToTimeline: { type: 'boolean', description: '是否将分析后的保留片段同步切分到 V1 时间轴，默认 true' },
      },
    },
  },
  {
    name: 'studio_edit_transcript',
    description: '操作当前视频的逐字稿与 T1 字幕轨：支持直接写入逐字稿句段、导入 SRT 文本、触发 Whisper ASR 转写，或自动标红口误/NG 废条。',
    inputSchema: {
      type: 'object',
      properties: {
        op: {
          type: 'string',
          enum: ['set_segments', 'import_srt', 'transcribe_asr', 'detect_ng', 'toggle_ng'],
          description: '逐字稿操作类型',
        },
        srtText: { type: 'string', description: '当 op=import_srt 时传入的 SRT 字幕文本' },
        segments: {
          type: 'array',
          description: '当 op=set_segments 时传入的句段数组 [{id,start,end,text,isNg}]',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              start: { type: 'number' },
              end: { type: 'number' },
              text: { type: 'string' },
              isNg: { type: 'boolean' },
            },
          },
        },
        ngIds: {
          type: 'array',
          description: '当 op=toggle_ng 时要切换删留状态的句段 ID 列表',
          items: { type: 'string' },
        },
      },
      required: ['op'],
    },
  },
  {
    name: 'studio_timeline_split',
    description: '在指定时间轴秒数位置，将 V1 主视频轨道上的对应片段一刀分割成两段（等同于剪映 Ctrl+B）。',
    inputSchema: {
      type: 'object',
      properties: {
        timeSec: { type: 'number', description: '分割点的时间轴秒数（不传则使用当前播放头位置）' },
      },
    },
  },
  {
    name: 'studio_timeline_edit_v1',
    description: '编辑 V1 主视频轨道上的片段：支持局部变速（0.8~1.5倍，如 1.1x 紧凑口播）、静音、修改起止点或删除。',
    inputSchema: {
      type: 'object',
      properties: {
        clipId: { type: 'string', description: 'V1 片段 ID（不传则默认作用于第一段或全部未删片段）' },
        applyToAll: { type: 'boolean', description: '是否应用到 V1 全部片段' },
        speed: { type: 'number', description: '播放倍速（0.8 ~ 1.5）' },
        muted: { type: 'boolean', description: '是否静音该片段' },
        sourceStart: { type: 'number', description: '修改源入点秒数' },
        sourceEnd: { type: 'number', description: '修改源出点秒数' },
        deleted: { type: 'boolean', description: '是否删除该片段' },
      },
    },
  },
  {
    name: 'studio_timeline_edit_broll',
    description: '直接管理时间轴 V2 轨上的 B-roll 素材（新增 AI 生图/信息卡/本地图上轨、调整入出点、切换画中画或全屏、调节画布坐标与大小、或删除）。',
    inputSchema: {
      type: 'object',
      properties: {
        op: { type: 'string', enum: ['add', 'update', 'delete', 'clear'], description: '操作类型' },
        brollId: { type: 'string', description: 'update/delete 时指定的 B-roll ID' },
        label: { type: 'string', description: 'B-roll 标题/卡片主标题' },
        caption: { type: 'string', description: '分镜描述或卡片副标题' },
        prompt: { type: 'string', description: 'AI 生图英文 Prompt' },
        localPath: { type: 'string', description: '若直接使用本地已有图片或视频，传入绝对路径' },
        visualType: { type: 'string', enum: ['ai_image', 'info_card'], description: '无 localPath 时的生成类型' },
        start: { type: 'number', description: '在时间轴上的入点秒数' },
        end: { type: 'number', description: '在时间轴上的出点秒数' },
        displayMode: { type: 'string', enum: ['pip', 'fullscreen'], description: '画中画或全屏覆盖' },
        kenBurns: { type: 'boolean', description: '静态图是否启用平滑微推进呼吸动效' },
        layout: {
          type: 'object',
          description: '画中画位置与大小百分比 {xPct, yPct, widthPct, heightPct}',
          properties: {
            xPct: { type: 'number' },
            yPct: { type: 'number' },
            widthPct: { type: 'number' },
            heightPct: { type: 'number' },
          },
        },
      },
      required: ['op'],
    },
  },
  {
    name: 'studio_ai_director_broll',
    description: '调用工作台「剪辑总导演 + 生图模型」结合当前逐字稿自动策划分镜表，批量生成高级感 B-roll 并铺入 V2 时间轴，同时设置标题、Hook 与高亮关键词。',
    inputSchema: {
      type: 'object',
      properties: {
        visualStyle: {
          type: 'string',
          enum: ['black-gold', 'cyber-hud', 'editorial-minimal', 'documentary-film'],
          description: '高级感视觉风格',
        },
        applyRecommendedSpeed: { type: 'boolean', description: '是否把导演推荐的紧凑口播倍速应用到 V1 轨' },
      },
    },
  },
  {
    name: 'studio_set_overlay_layout',
    description: '精准调整预览画布上任意包装元素的位置与大小（100% 同步工作区预览与 FFmpeg 渲染）。',
    inputSchema: {
      type: 'object',
      properties: {
        elementId: {
          type: 'string',
          enum: ['title', 'hook', 'subtitle', 'ipBadge', 'progressBar', 'brollPip'],
          description: '目标元素 ID',
        },
        xPct: { type: 'number', description: '水平中心点百分比 (5~95)' },
        yPct: { type: 'number', description: '垂直中心点百分比 (4~96)' },
        scale: { type: 'number', description: '字体/元素缩放倍率 (0.5~2.2)' },
        widthPct: { type: 'number', description: '进度条或 B-roll 宽度百分比' },
        heightPct: { type: 'number', description: '进度条或 B-roll 高度百分比' },
      },
      required: ['elementId'],
    },
  },
  {
    name: 'studio_update_fine_config',
    description: '批量更新精剪包装参数：字幕风格预设、1.3x 高亮关键词、顶部大标题、开场 Hook、底纹模式、推拉缩放、进度条、可选 IP 胶囊标及 BGM 路径。',
    inputSchema: {
      type: 'object',
      properties: {
        subtitlePresetId: {
          type: 'string',
          enum: ['black-gold', 'warm-pop', 'neon-cyan', 'minimal-white', 'alert-red', 'bilingual-pro'],
        },
        highlightWords: { type: 'array', items: { type: 'string' } },
        enableKeywordBoost: { type: 'boolean' },
        enableLineSplit: { type: 'boolean' },
        showTitle: { type: 'boolean' },
        titleText: { type: 'string' },
        showHook: { type: 'boolean' },
        hookText: { type: 'string' },
        hookDurationSec: { type: 'number' },
        showProgressBar: { type: 'boolean' },
        progressStyle: { type: 'string', enum: ['minimal', 'chapters'] },
        chapterCount: { type: 'number' },
        bgMode: { type: 'string', enum: ['auto-dynamic', 'blur', 'solid'] },
        enableAutoZoom: { type: 'boolean' },
        zoomStrength: { type: 'number' },
        bgmPath: { type: 'string' },
        bgmVolume: { type: 'number' },
        bgmDucking: { type: 'boolean' },
        showIpBadge: { type: 'boolean', description: '默认关闭，仅在明确要求添加时设为 true' },
        ipBadgeText: { type: 'string', description: 'IP 胶囊标文本（不预设，按需填写）' },
        outputDir: { type: 'string' },
      },
    },
  },
  {
    name: 'studio_set_playhead',
    description: '移动工作台时间轴白色播放头到指定时间（秒），使工作区画面与时间轴定位到该时刻。',
    inputSchema: {
      type: 'object',
      properties: {
        timeSec: { type: 'number', description: '目标时间轴秒数' },
      },
      required: ['timeSec'],
    },
  },
  {
    name: 'studio_export_rough',
    description: '执行粗剪管线渲染导出（先剪完→后降噪→再切口平滑防爆音），返回经过 ffprobe 核验的成品路径与时长对照。',
    inputSchema: {
      type: 'object',
      properties: {
        mediaId: { type: 'string', description: '指定导出某条素材（不传则导出当前激活素材）' },
        outputDir: { type: 'string', description: '输出文件夹路径，留空则默认在源目录建 AI 粗剪' },
        denoiseStrength: { type: 'string', enum: ['off', 'light', 'medium', 'strong'] },
        audioSmooth: { type: 'boolean' },
      },
    },
  },
  {
    name: 'studio_export_fine',
    description: '编译当前多轨时间轴（V1 切割变速 + V2 多条 B-roll + T1 高定字幕 + HUD + BGM 闪避）并渲染导出最终成片与 .srt 字幕。',
    inputSchema: {
      type: 'object',
      properties: {
        outputDir: { type: 'string', description: '精剪成品输出目录（留空则默认在源目录建 AI 精剪）' },
        fileNamePrefix: { type: 'string', description: '可选自定义输出文件名前缀' },
      },
    },
  },
];

function createDefaultTimelineForMedia(media) {
  const dur = Math.max(0.5, Number(media?.duration) || 10);
  return {
    videoClips: [
      {
        id: 'vclip_1',
        label: media?.displayName || media?.name || '主视频',
        sourceStart: 0,
        sourceEnd: dur,
        speed: 1,
        muted: false,
      },
    ],
    brollClips: [],
    bgmOffsetSec: 0,
    tracks: {
      t1: { locked: false, hidden: false, muted: false },
      v2: { locked: false, hidden: false, muted: false },
      v1: { locked: false, hidden: false, muted: false },
      a1: { locked: false, hidden: false, muted: false },
    },
  };
}

function getOrInitTimeline(media) {
  if (media.timeline && Array.isArray(media.timeline.videoClips) && media.timeline.videoClips.length > 0) {
    return media.timeline;
  }
  return createDefaultTimelineForMedia(media);
}

function mutateActiveMedia(updater) {
  const active = workspaceStore.getActiveMedia();
  if (!active) {
    throw new Error('当前工作台没有已导入的视频素材，请先调用 studio_import_media 导入视频。');
  }
  const updated = updater(active);
  const nextList = workspaceStore.state.mediaList.map((m) => (m.id === active.id ? updated : m));
  workspaceStore.state.mediaList = nextList;
  return updated;
}

/**
 * 统一执行任意接管指令，并自动通过 SSE 同步到在线工作台界面
 */
export async function executeAgentAction(actionName, args = {}, caller = 'external-ai') {
  if (actionName === 'studio_get_state') {
    return workspaceStore.getCompactSnapshot();
  }

  if (!workspaceStore.controlEnabled) {
    throw new Error('工作台当前已开启「只读保护 / 暂停 AI 接管」，请在界面右上角重新允许 AI 接管后重试。');
  }

  const logMeta = { caller, action: actionName };

  switch (actionName) {
    case 'studio_import_media': {
      if (args.targetPath) {
        const res = await scanMediaPath(args.targetPath);
        if (!res.items?.length) {
          throw new Error(`未在路径中找到可用视频文件: ${args.targetPath}`);
        }
        const hydrated = await Promise.all(
          res.items.map(async (it) => {
            let assets = { thumbnails: [], waveform: [] };
            try {
              assets = await extractTimelineAssets(it.path, it.id);
            } catch {}
            return {
              ...it,
              status: 'pending',
              thumbnails: assets.thumbnails,
              waveform: assets.waveform,
              timeline: createDefaultTimelineForMedia(it),
            };
          })
        );
        const existingPaths = new Set(workspaceStore.state.mediaList.map((x) => x.path));
        const merged = [...workspaceStore.state.mediaList];
        for (const h of hydrated) {
          if (!existingPaths.has(h.path)) merged.push(h);
        }
        const activeId = workspaceStore.state.activeId || hydrated[0].id;
        workspaceStore.applyAgentMutation(
          { mediaList: merged, activeId, timelineTime: 0 },
          { ...logMeta, summary: `导入 ${hydrated.length} 条视频（过滤 ${res.skippedHidden?.length || 0} 个隐藏文件）` }
        );
        return {
          importedCount: hydrated.length,
          skippedHidden: res.skippedHidden,
          activeId,
          items: hydrated.map((x) => ({ id: x.id, name: x.name, duration: x.duration, width: x.width, height: x.height })),
        };
      }

      if (args.selectMediaId || args.selectFileName) {
        const target = workspaceStore.state.mediaList.find(
          (m) =>
            (args.selectMediaId && m.id === args.selectMediaId) ||
            (args.selectFileName && (m.displayName || m.name).includes(args.selectFileName))
        );
        if (!target) throw new Error('未找到指定的素材');
        workspaceStore.applyAgentMutation(
          { activeId: target.id, timelineTime: 0 },
          { ...logMeta, summary: `切换当前视频为「${target.name}」` }
        );
        return { activeId: target.id, name: target.name };
      }

      throw new Error('请提供 targetPath 或 selectMediaId / selectFileName');
    }

    case 'studio_set_mode': {
      const nextFine = { ...workspaceStore.state.fineConfig };
      if (args.targetAspect && args.targetAspect !== nextFine.targetAspect) {
        nextFine.targetAspect = args.targetAspect;
        nextFine.overlayLayout = defaultOverlayLayout(args.targetAspect);
      }
      if (args.visualStyle) {
        nextFine.visualStyle = args.visualStyle;
      }
      const nextMode = args.mode || workspaceStore.state.mode;
      workspaceStore.applyAgentMutation(
        { mode: nextMode, fineConfig: nextFine },
        { ...logMeta, summary: `切换为「${nextMode === 'fine' ? '多轨精剪' : '批量粗剪'}」${args.targetAspect ? ` · ${args.targetAspect}` : ''}` }
      );
      return { mode: nextMode, targetAspect: nextFine.targetAspect, visualStyle: nextFine.visualStyle };
    }

    case 'studio_run_rough_cut_analyze': {
      const active = workspaceStore.getActiveMedia();
      if (!active) throw new Error('没有可分析的视频素材');
      const rc = {
        ...workspaceStore.state.roughConfig,
        ...(args.noiseDb !== undefined ? { noiseDb: Number(args.noiseDb) } : {}),
        ...(args.minSilenceSec !== undefined ? { minSilenceSec: Number(args.minSilenceSec) } : {}),
        ...(args.keepGapSec !== undefined ? { keepGapSec: Number(args.keepGapSec) } : {}),
        ...(args.trimEdges !== undefined ? { trimEdges: Boolean(args.trimEdges) } : {}),
        ...(args.depthMode ? { depthMode: args.depthMode } : {}),
      };
      const silences = active.hasAudio
        ? await detectSilenceIntervals(active.path, {
            noiseDb: rc.noiseDb,
            minSilenceSec: rc.minSilenceSec,
            duration: active.duration,
          })
        : [];

      const excludedRanges =
        rc.depthMode === 'silence_and_ng'
          ? (active.transcript || []).filter((s) => s.isNg).map((s) => ({ start: s.start, end: s.end, reason: 'ng_cut' }))
          : [];

      const plan = buildKeepSegments(active.duration, silences, {
        keepGapSec: rc.keepGapSec,
        trimEdges: rc.trimEdges,
        excludedRanges,
      });

      const baseTl = getOrInitTimeline(active);
      const syncV1 = args.syncToTimeline !== false;
      const nextV1 = syncV1
        ? plan.keepSegments.map((k, idx) => ({
            id: `rc_seg_${idx + 1}`,
            label: `片段 ${idx + 1}`,
            sourceStart: k.start,
            sourceEnd: k.end,
            speed: 1,
            muted: false,
          }))
        : baseTl.videoClips;

      mutateActiveMedia((m) => ({
        ...m,
        status: 'analyzed',
        silences,
        keepSegments: plan.keepSegments,
        removedSegments: plan.removedSegments,
        estimatedDuration: plan.estimatedDuration,
        savedDuration: plan.savedDuration,
        timeline: { ...baseTl, videoClips: nextV1 },
      }));

      workspaceStore.applyAgentMutation(
        { roughConfig: rc },
        { ...logMeta, summary: `粗剪分析完成：原 ${plan.originalDuration}s → 预计 ${plan.estimatedDuration}s` }
      );
      return plan;
    }

    case 'studio_edit_transcript': {
      const active = workspaceStore.getActiveMedia();
      if (!active) throw new Error('请先导入视频素材');

      if (args.op === 'set_segments') {
        const segs = (args.segments || []).map((s, idx) => ({
          id: s.id || `seg_${idx + 1}`,
          start: Number(s.start) || 0,
          end: Number(s.end) || 2,
          text: String(s.text || ''),
          isNg: Boolean(s.isNg),
          keywords: s.keywords || [],
        }));
        mutateActiveMedia((m) => ({ ...m, transcript: segs }));
        workspaceStore.applyAgentMutation({}, { ...logMeta, summary: `写入 ${segs.length} 条逐字稿字幕` });
        return { count: segs.length };
      }

      if (args.op === 'import_srt') {
        const segs = parseSrtContent(args.srtText || '');
        mutateActiveMedia((m) => ({ ...m, transcript: segs }));
        workspaceStore.applyAgentMutation({}, { ...logMeta, summary: `导入 ${segs.length} 条 SRT 字幕` });
        return { count: segs.length };
      }

      if (args.op === 'transcribe_asr') {
        const segs = await transcribeWithWhisper(active.path, workspaceStore.state.aiSettings);
        mutateActiveMedia((m) => ({ ...m, transcript: segs }));
        workspaceStore.applyAgentMutation({}, { ...logMeta, summary: `ASR 转写完成（${segs.length} 句）` });
        return { count: segs.length, segments: segs };
      }

      if (args.op === 'detect_ng') {
        const segs = active.transcript || [];
        const res = await detectNgSegments(segs, workspaceStore.state.aiSettings);
        const ngSet = new Set(res.ngIds || []);
        mutateActiveMedia((m) => ({
          ...m,
          transcript: segs.map((s) => ({
            ...s,
            isNg: ngSet.has(s.id),
            ngReason: res.reasons?.[s.id] || s.ngReason,
          })),
        }));
        workspaceStore.applyAgentMutation({}, { ...logMeta, summary: `标记 ${ngSet.size} 条口误/NG 废条` });
        return res;
      }

      if (args.op === 'toggle_ng') {
        const idSet = new Set(args.ngIds || []);
        mutateActiveMedia((m) => ({
          ...m,
          transcript: (m.transcript || []).map((s) => (idSet.has(s.id) ? { ...s, isNg: !s.isNg } : s)),
        }));
        workspaceStore.applyAgentMutation({}, { ...logMeta, summary: `切换 ${idSet.size} 句删留状态` });
        return { toggled: Array.from(idSet) };
      }

      throw new Error(`未知逐字稿操作: ${args.op}`);
    }

    case 'studio_timeline_split': {
      const active = workspaceStore.getActiveMedia();
      if (!active) throw new Error('请先导入视频素材');
      const tl = getOrInitTimeline(active);
      const splitTime = typeof args.timeSec === 'number' ? args.timeSec : workspaceStore.state.timelineTime;

      let cursor = 0;
      let splitDone = false;
      const nextClips = [];
      for (const c of tl.videoClips) {
        if (c.deleted) {
          nextClips.push(c);
          continue;
        }
        const dur = Math.max(0.08, (c.sourceEnd - c.sourceStart) / (c.speed || 1));
        const tlStart = cursor;
        const tlEnd = cursor + dur;
        cursor = tlEnd;

        if (!splitDone && splitTime > tlStart + 0.1 && splitTime < tlEnd - 0.1) {
          const srcSplit = Number((c.sourceStart + (splitTime - tlStart) * (c.speed || 1)).toFixed(3));
          nextClips.push({ ...c, id: `${c.id}_a_${Date.now().toString(36).slice(-3)}`, sourceEnd: srcSplit });
          nextClips.push({ ...c, id: `${c.id}_b_${Date.now().toString(36).slice(-3)}`, sourceStart: srcSplit });
          splitDone = true;
        } else {
          nextClips.push(c);
        }
      }

      if (!splitDone) {
        throw new Error(`时间点 ${splitTime}s 未落在可分割的 V1 片段内部`);
      }

      mutateActiveMedia((m) => ({ ...m, timeline: { ...tl, videoClips: nextClips } }));
      workspaceStore.applyAgentMutation(
        { timelineTime: splitTime },
        { ...logMeta, summary: `在 ${splitTime.toFixed(2)}s 分割 V1 主视频轨` }
      );
      return { splitAt: splitTime, clipCount: nextClips.filter((x) => !x.deleted).length };
    }

    case 'studio_timeline_edit_v1': {
      const active = workspaceStore.getActiveMedia();
      if (!active) throw new Error('请先导入视频素材');
      const tl = getOrInitTimeline(active);
      const targetId = args.clipId || tl.videoClips.find((c) => !c.deleted)?.id;

      const nextClips = tl.videoClips.map((c) => {
        if (!args.applyToAll && c.id !== targetId) return c;
        return {
          ...c,
          ...(typeof args.speed === 'number' ? { speed: Math.max(0.5, Math.min(2.5, args.speed)) } : {}),
          ...(typeof args.muted === 'boolean' ? { muted: args.muted } : {}),
          ...(typeof args.sourceStart === 'number' ? { sourceStart: Math.max(0, args.sourceStart) } : {}),
          ...(typeof args.sourceEnd === 'number' ? { sourceEnd: Math.max(0.1, args.sourceEnd) } : {}),
          ...(typeof args.deleted === 'boolean' ? { deleted: args.deleted } : {}),
        };
      });

      mutateActiveMedia((m) => ({ ...m, timeline: { ...tl, videoClips: nextClips } }));
      workspaceStore.applyAgentMutation(
        {},
        {
          ...logMeta,
          summary: args.speed
            ? `设置 V1 片段倍速为 ${args.speed}×`
            : args.deleted
              ? '删除 V1 选中片段'
              : '更新 V1 片段参数',
        }
      );
      return { videoClips: nextClips };
    }

    case 'studio_timeline_edit_broll': {
      const active = workspaceStore.getActiveMedia();
      if (!active) throw new Error('请先导入视频素材');
      const tl = getOrInitTimeline(active);

      if (args.op === 'clear') {
        mutateActiveMedia((m) => ({ ...m, timeline: { ...tl, brollClips: [] } }));
        workspaceStore.applyAgentMutation({}, { ...logMeta, summary: '清空 V2 B-roll 轨道' });
        return { count: 0 };
      }

      if (args.op === 'delete') {
        const nextBrolls = tl.brollClips.filter((b) => b.id !== args.brollId);
        mutateActiveMedia((m) => ({ ...m, timeline: { ...tl, brollClips: nextBrolls } }));
        workspaceStore.applyAgentMutation({}, { ...logMeta, summary: `删除 B-roll (${args.brollId})` });
        return { count: nextBrolls.length };
      }

      if (args.op === 'update') {
        const nextBrolls = tl.brollClips.map((b) =>
          b.id === args.brollId
            ? {
                ...b,
                ...(args.label ? { label: args.label } : {}),
                ...(typeof args.start === 'number' ? { start: args.start } : {}),
                ...(typeof args.end === 'number' ? { end: args.end } : {}),
                ...(args.displayMode ? { displayMode: args.displayMode } : {}),
                ...(typeof args.kenBurns === 'boolean' ? { kenBurns: args.kenBurns } : {}),
                ...(args.layout ? { layout: { ...b.layout, ...args.layout } } : {}),
              }
            : b
        );
        mutateActiveMedia((m) => ({ ...m, timeline: { ...tl, brollClips: nextBrolls } }));
        workspaceStore.applyAgentMutation({}, { ...logMeta, summary: `更新 B-roll (${args.brollId})` });
        return { brollClips: nextBrolls };
      }

      if (args.op === 'add') {
        const s = Number(args.start ?? 1);
        const e = Number(args.end ?? s + 2.8);
        const displayMode = args.displayMode === 'fullscreen' ? 'fullscreen' : 'pip';
        const defaultLayout = { ...workspaceStore.state.fineConfig.overlayLayout.brollPip, ...(args.layout || {}) };
        let assetPath = args.localPath || '';
        let fileName = assetPath ? path.basename(assetPath) : '';
        let source = 'uploaded';

        if (!assetPath) {
          const imageCfg = resolveRoleConfig(workspaceStore.state.aiSettings, 'imageGen');
          const gen = await generateBrollAsset({
            plan: {
              label: args.label || '核心洞察',
              caption: args.caption || '',
              prompt: args.prompt || '',
              visualType: args.visualType || 'ai_image',
              displayMode,
            },
            visualStyle: workspaceStore.state.fineConfig.visualStyle,
            targetAspect: workspaceStore.state.fineConfig.targetAspect,
            imageConfig: imageCfg,
          });
          assetPath = gen.path;
          fileName = gen.fileName;
          source = gen.source;
        }

        const newClip = {
          id: `broll_agent_${Date.now().toString(36)}`,
          label: args.label || 'AI B-roll',
          caption: args.caption || '',
          prompt: args.prompt || '',
          path: assetPath,
          fileName,
          start: s,
          end: e,
          displayMode,
          visualType: args.localPath ? 'uploaded' : args.visualType || 'ai_image',
          source,
          kenBurns: args.kenBurns !== false,
          layout: defaultLayout,
          status: 'ready',
        };
        const nextBrolls = [...tl.brollClips, newClip];
        mutateActiveMedia((m) => ({ ...m, timeline: { ...tl, brollClips: nextBrolls } }));
        workspaceStore.applyAgentMutation(
          { mode: 'fine', timelineTime: s },
          { ...logMeta, summary: `添加 B-roll「${newClip.label}」(${s}s-${e}s)` }
        );
        return newClip;
      }

      throw new Error(`未知 B-roll 操作: ${args.op}`);
    }

    case 'studio_ai_director_broll': {
      const active = workspaceStore.getActiveMedia();
      if (!active) throw new Error('请先导入视频素材');
      const tl = getOrInitTimeline(active);
      const totalDur = tl.videoClips
        .filter((c) => !c.deleted)
        .reduce((acc, c) => acc + (c.sourceEnd - c.sourceStart) / (c.speed || 1), 0);

      const style = args.visualStyle || workspaceStore.state.fineConfig.visualStyle || 'black-gold';
      const segs = active.transcript || [];
      const plan = await planDirectorStoryboard({
        segments: segs,
        totalDuration: totalDur || active.duration,
        visualStyle: style,
        targetAspect: workspaceStore.state.fineConfig.targetAspect,
        aiConfig: workspaceStore.state.aiSettings,
      });

      const imageCfg = resolveRoleConfig(workspaceStore.state.aiSettings, 'imageGen');
      const generatedBrolls = await Promise.all(
        (plan.brollPlans || []).map(async (p) => {
          const gen = await generateBrollAsset({
            plan: p,
            visualStyle: style,
            targetAspect: workspaceStore.state.fineConfig.targetAspect,
            imageConfig: imageCfg,
          });
          return {
            ...p,
            path: gen.path,
            fileName: gen.fileName,
            source: gen.source,
            fallbackReason: gen.fallbackReason,
            kenBurns: true,
            status: 'ready',
          };
        })
      );

      const nextV1 = args.applyRecommendedSpeed
        ? tl.videoClips.map((c) => ({ ...c, speed: plan.recommendedSpeed || 1.05 }))
        : tl.videoClips;

      mutateActiveMedia((m) => ({
        ...m,
        timeline: { ...tl, videoClips: nextV1, brollClips: generatedBrolls },
      }));

      const nextFine = {
        ...workspaceStore.state.fineConfig,
        visualStyle: style,
        showTitle: Boolean(plan.titleText) || workspaceStore.state.fineConfig.showTitle,
        titleText: plan.titleText || workspaceStore.state.fineConfig.titleText,
        showHook: Boolean(plan.hookText),
        hookText: plan.hookText || workspaceStore.state.fineConfig.hookText,
        highlightWords: plan.highlightWords?.length ? plan.highlightWords : workspaceStore.state.fineConfig.highlightWords,
      };

      workspaceStore.applyAgentMutation(
        { mode: 'fine', fineConfig: nextFine },
        { ...logMeta, summary: `AI 导演生成 ${generatedBrolls.length} 组高级感 B-roll 并上轨` }
      );
      return {
        titleText: nextFine.titleText,
        hookText: nextFine.hookText,
        recommendedSpeed: plan.recommendedSpeed,
        highlightWords: nextFine.highlightWords,
        brollClips: generatedBrolls,
      };
    }

    case 'studio_set_overlay_layout': {
      const el = args.elementId;
      const curLayout = workspaceStore.state.fineConfig.overlayLayout;
      const curBox = curLayout[el] || { xPct: 50, yPct: 50, scale: 1 };
      const patch = {
        ...(typeof args.xPct === 'number' ? { xPct: Math.max(5, Math.min(95, args.xPct)) } : {}),
        ...(typeof args.yPct === 'number' ? { yPct: Math.max(4, Math.min(96, args.yPct)) } : {}),
        ...(typeof args.scale === 'number' ? { scale: Math.max(0.5, Math.min(2.2, args.scale)) } : {}),
        ...(typeof args.widthPct === 'number' ? { widthPct: Math.max(16, Math.min(96, args.widthPct)) } : {}),
        ...(typeof args.heightPct === 'number' ? { heightPct: Math.max(0.5, Math.min(80, args.heightPct)) } : {}),
      };
      const nextFine = {
        ...workspaceStore.state.fineConfig,
        overlayLayout: {
          ...curLayout,
          [el]: { ...curBox, ...patch },
        },
      };
      workspaceStore.applyAgentMutation(
        { mode: 'fine', fineConfig: nextFine },
        { ...logMeta, summary: `调整画布「${el}」位置与大小` }
      );
      return nextFine.overlayLayout[el];
    }

    case 'studio_update_fine_config': {
      const nextFine = {
        ...workspaceStore.state.fineConfig,
        ...args,
      };
      workspaceStore.applyAgentMutation(
        { mode: 'fine', fineConfig: nextFine },
        { ...logMeta, summary: '更新精剪包装参数' }
      );
      return nextFine;
    }

    case 'studio_set_playhead': {
      const t = Math.max(0, Number(args.timeSec) || 0);
      workspaceStore.applyAgentMutation({ timelineTime: t }, { ...logMeta, summary: `定位播放头至 ${t.toFixed(2)}s` });
      return { timelineTime: t };
    }

    case 'studio_export_rough': {
      const target =
        (args.mediaId && workspaceStore.state.mediaList.find((m) => m.id === args.mediaId)) ||
        workspaceStore.getActiveMedia();
      if (!target) throw new Error('没有可导出的粗剪视频');

      const rc = workspaceStore.state.roughConfig;
      const caps = await detectRuntimeCapabilities();
      const encoder = workspaceStore.state.aiSettings?.preferredEncoder || caps.encoders[0] || 'libx264';
      const outDir = (args.outputDir || rc.outputDir || '').trim() || path.join(path.dirname(target.path), 'AI 粗剪');
      const baseNoExt = path.basename(target.name, path.extname(target.name));
      const outFile = await resolveOutputFilePath(outDir, baseNoExt, '.mp4', false);

      let keepSegs = target.keepSegments;
      if (!keepSegs?.length) {
        const silences = target.hasAudio
          ? await detectSilenceIntervals(target.path, { noiseDb: rc.noiseDb, minSilenceSec: rc.minSilenceSec, duration: target.duration })
          : [];
        const plan = buildKeepSegments(target.duration, silences, { keepGapSec: rc.keepGapSec, trimEdges: rc.trimEdges });
        keepSegs = plan.keepSegments;
      }

      const res = await runRoughCutPipeline({
        inputPath: target.path,
        outputPath: outFile,
        keepSegments: keepSegs,
        hasAudio: target.hasAudio,
        denoiseStrength: args.denoiseStrength || rc.denoiseStrength,
        audioSmooth: args.audioSmooth !== undefined ? Boolean(args.audioSmooth) : rc.audioSmooth,
        preferredEncoder: encoder,
        resolutionCap: rc.resolutionCap,
      });

      const nextList = workspaceStore.state.mediaList.map((m) =>
        m.id === target.id
          ? { ...m, status: 'done', roughOutputPath: res.outputPath, roughOutputDuration: res.verifiedMeta.duration }
          : m
      );
      workspaceStore.applyAgentMutation(
        { mediaList: nextList },
        { ...logMeta, summary: `粗剪导出完成：${path.basename(res.outputPath)} (${res.verifiedMeta.duration}s)` }
      );
      return {
        outputPath: res.outputPath,
        originalDuration: res.originalMeta.duration,
        outputDuration: res.verifiedMeta.duration,
        width: res.verifiedMeta.width,
        height: res.verifiedMeta.height,
        sizeBytes: res.verifiedMeta.sizeBytes,
      };
    }

    case 'studio_export_fine': {
      const active = workspaceStore.getActiveMedia();
      if (!active) throw new Error('没有可导出的精剪视频');

      const fc = workspaceStore.state.fineConfig;
      const tl = getOrInitTimeline(active);
      const caps = await detectRuntimeCapabilities();
      const encoder = workspaceStore.state.aiSettings?.preferredEncoder || caps.encoders[0] || 'libx264';
      const outDir = (args.outputDir || fc.outputDir || '').trim() || path.join(path.dirname(active.path), 'AI 精剪');
      const baseNoExt = args.fileNamePrefix || `${path.basename(active.name, path.extname(active.name))}_精剪`;
      const outFile = await resolveOutputFilePath(outDir, baseNoExt, '.mp4', false);

      const res = await runFineCutPipeline({
        inputPath: active.path,
        outputPath: outFile,
        timeline: tl,
        targetAspect: fc.targetAspect,
        bgMode: fc.bgMode,
        enableAutoZoom: fc.enableAutoZoom,
        zoomStrength: fc.zoomStrength,
        zoomIntervalSec: fc.zoomIntervalSec,
        brollPath: fc.brollPath,
        brollStart: fc.brollStart,
        brollEnd: fc.brollEnd,
        bgmPath: fc.bgmPath,
        bgmVolume: fc.bgmVolume,
        bgmDucking: fc.bgmDucking,
        subtitles: (active.transcript || []).filter((s) => !s.isNg),
        subtitlePresetId: fc.subtitlePresetId,
        highlightWords: fc.highlightWords,
        enableKeywordBoost: fc.enableKeywordBoost,
        enableLineSplit: fc.enableLineSplit,
        showTitle: fc.showTitle,
        titleText: fc.titleText,
        showHook: fc.showHook,
        hookText: fc.hookText,
        hookDurationSec: fc.hookDurationSec,
        showIpBadge: Boolean(fc.showIpBadge) && Boolean((fc.ipBadgeText || '').trim()),
        ipBadgeText: (fc.ipBadgeText || '').trim(),
        showProgressBar: fc.showProgressBar,
        progressStyle: fc.progressStyle,
        chapterCount: fc.chapterCount,
        overlayLayout: fc.overlayLayout,
        preferredEncoder: encoder,
        exportSrt: fc.exportSrt,
      });

      workspaceStore.applyAgentMutation(
        {},
        { ...logMeta, summary: `精剪渲染导出完成：${path.basename(res.outputPath)} (${res.verifiedMeta.width}×${res.verifiedMeta.height})` }
      );
      return {
        outputPath: res.outputPath,
        srtOutputPath: res.srtOutputPath,
        duration: res.verifiedMeta.duration,
        width: res.verifiedMeta.width,
        height: res.verifiedMeta.height,
        sizeBytes: res.verifiedMeta.sizeBytes,
      };
    }

    default:
      throw new Error(`未识别的接管指令: ${actionName}`);
  }
}

/** 导出标准 OpenAI Function Calling Tools 格式 */
export function buildOpenAiToolsSchema() {
  return AGENT_TOOL_DEFINITIONS.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.inputSchema,
    },
  }));
}

/** 导出标准 OpenAPI 3.1 描述，可直接用于 ChatGPT Custom Actions / 外部 REST 客户端 */
export function buildOpenApiSpec(serverOrigin = 'http://127.0.0.1:3179') {
  return {
    openapi: '3.1.0',
    info: {
      title: '鹤诗的短视频剪辑工作台 · AI 接管控制接口',
      version: '2.0.0',
      description: '支持 Antigravity / ChatGPT / Claude / Cursor / Codex 等桌面 AI 统一读取状态并驱动短视频粗剪、多轨时间轴编辑、B-roll 生成与渲染导出。',
    },
    servers: [{ url: serverOrigin }],
    paths: {
      '/api/agent/state': {
        get: {
          operationId: 'studio_get_state',
          summary: '读取工作台当前完整状态快照',
          responses: { '200': { description: 'OK' } },
        },
      },
      '/api/agent/execute': {
        post: {
          operationId: 'studio_execute_action',
          summary: '执行统一剪辑接管动作',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['action'],
                  properties: {
                    action: {
                      type: 'string',
                      enum: AGENT_TOOL_DEFINITIONS.map((t) => t.name),
                    },
                    args: { type: 'object' },
                    caller: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'OK' } },
        },
      },
    },
  };
}
