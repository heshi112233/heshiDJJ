/**
 * 工作台全局状态总线与实时同步引擎
 * 负责维护浏览器 UI 与外部桌面 AI（Antigravity / GPT / Claude / Cursor / Codex）的统一状态视图与 SSE 实时推送
 */

function defaultOverlayLayout(aspect = '9:16') {
  if (aspect === '16:9') {
    return {
      title: { xPct: 50, yPct: 11, scale: 0.9 },
      hook: { xPct: 50, yPct: 44, scale: 1.0 },
      subtitle: { xPct: 50, yPct: 83, scale: 0.95 },
      ipBadge: { xPct: 14, yPct: 12, scale: 0.9 },
      progressBar: { xPct: 50, yPct: 95, scale: 1, widthPct: 88, heightPct: 1.4 },
      brollPip: { xPct: 78, yPct: 30, scale: 1, widthPct: 30, heightPct: 34 },
    };
  }
  return {
    title: { xPct: 50, yPct: 13, scale: 1.0 },
    hook: { xPct: 50, yPct: 44, scale: 1.05 },
    subtitle: { xPct: 50, yPct: 75, scale: 1.0 },
    ipBadge: { xPct: 50, yPct: 85, scale: 1.0 },
    progressBar: { xPct: 50, yPct: 92, scale: 1, widthPct: 82, heightPct: 1.1 },
    brollPip: { xPct: 72, yPct: 26, scale: 1, widthPct: 38, heightPct: 22 },
  };
}

class WorkspaceStore {
  constructor() {
    this.version = 1;
    this.controlEnabled = true;
    this.computeMode = 'desktop_cloud'; // desktop_cloud（默认：桌面AI云端算力主导）| studio_api
    this.authToken = '';
    this.recentLogs = [];
    this.sseClients = new Set();

    this.state = {
      mode: 'rough',
      mediaList: [],
      activeId: null,
      timelineTime: 0,
      roughConfig: {
        depthMode: 'silence_and_ng',
        noiseDb: -32,
        minSilenceSec: 0.35,
        keepGapSec: 0.25,
        trimEdges: true,
        denoiseStrength: 'medium',
        audioSmooth: true,
        resolutionCap: 'original',
        outputDir: '',
        batchSize: 2,
      },
      fineConfig: {
        targetAspect: '9:16',
        visualStyle: 'black-gold',
        bgMode: 'auto-dynamic',
        enableAutoZoom: true,
        zoomStrength: 0.12,
        zoomIntervalSec: 6,
        brollPath: null,
        brollName: null,
        brollStart: 2,
        brollEnd: 6,
        bgmPath: null,
        bgmName: null,
        bgmVolume: 0.22,
        bgmDucking: true,
        subtitlePresetId: 'black-gold',
        highlightWords: [],
        enableKeywordBoost: true,
        enableLineSplit: true,
        showTitle: true,
        titleText: '',
        showHook: false,
        hookText: '',
        hookDurationSec: 3,
        // 严格遵守：不预设 IP 胶囊标文字
        showIpBadge: false,
        ipBadgeText: '',
        showProgressBar: true,
        progressStyle: 'minimal',
        chapterCount: 4,
        exportSrt: true,
        outputDir: '',
        overlayLayout: defaultOverlayLayout('9:16'),
      },
      aiSettings: {},
    };
  }

  getControlStatus() {
    return {
      controlEnabled: this.controlEnabled,
      computeMode: this.computeMode,
      hasToken: Boolean(this.authToken),
      version: this.version,
      onlineUiClients: this.sseClients.size,
      recentLogs: this.recentLogs.slice(0, 15),
    };
  }

  setControlSettings({ controlEnabled, authToken, computeMode }) {
    if (typeof controlEnabled === 'boolean') {
      this.controlEnabled = controlEnabled;
    }
    if (typeof authToken === 'string') {
      this.authToken = authToken.trim();
    }
    if (computeMode === 'desktop_cloud' || computeMode === 'studio_api') {
      this.computeMode = computeMode;
    }
    this.broadcast('control_status', this.getControlStatus());
    return this.getControlStatus();
  }

  verifyAuth(req) {
    if (!this.authToken) return true;
    const headerAuth = String(req.headers?.authorization || '');
    const bearer = headerAuth.startsWith('Bearer ') ? headerAuth.slice(7).trim() : '';
    const xToken = String(req.headers?.['x-agent-token'] || req.query?.token || '').trim();
    return bearer === this.authToken || xToken === this.authToken;
  }

  /** 由前端工作台周期性或交互后主动上报同步状态（不会反推播给同一端造成死循环） */
  syncFromFrontend(patch = {}) {
    if (patch.mode) this.state.mode = patch.mode;
    if (Array.isArray(patch.mediaList)) this.state.mediaList = patch.mediaList;
    if ('activeId' in patch) this.state.activeId = patch.activeId;
    if (typeof patch.timelineTime === 'number') this.state.timelineTime = patch.timelineTime;
    if (patch.roughConfig) this.state.roughConfig = { ...this.state.roughConfig, ...patch.roughConfig };
    if (patch.fineConfig) this.state.fineConfig = { ...this.state.fineConfig, ...patch.fineConfig };
    if (patch.aiSettings) this.state.aiSettings = patch.aiSettings;
    this.version += 1;
    return { ok: true, version: this.version };
  }

  /** 由外部 AI 接管更新工作台状态，立即广播给所有打开的浏览器工作台 */
  applyAgentMutation(patch = {}, logEntry = null) {
    if (patch.mode) this.state.mode = patch.mode;
    if (Array.isArray(patch.mediaList)) this.state.mediaList = patch.mediaList;
    if ('activeId' in patch) this.state.activeId = patch.activeId;
    if (typeof patch.timelineTime === 'number') this.state.timelineTime = patch.timelineTime;
    if (patch.roughConfig) this.state.roughConfig = { ...this.state.roughConfig, ...patch.roughConfig };
    if (patch.fineConfig) this.state.fineConfig = { ...this.state.fineConfig, ...patch.fineConfig };

    this.version += 1;
    if (logEntry) {
      this.recentLogs.unshift({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        ...logEntry,
      });
      if (this.recentLogs.length > 30) {
        this.recentLogs = this.recentLogs.slice(0, 30);
      }
    }

    this.broadcast('agent_state_update', {
      version: this.version,
      state: this.state,
      log: logEntry,
      controlStatus: this.getControlStatus(),
    });
    return this.version;
  }

  getActiveMedia() {
    if (!this.state.mediaList.length) return null;
    return this.state.mediaList.find((m) => m.id === this.state.activeId) || this.state.mediaList[0];
  }

  /** 返回适合大模型阅读的紧凑状态摘要（省略冗长的缩略图和波形大数组） */
  getCompactSnapshot() {
    const active = this.getActiveMedia();
    return {
      version: this.version,
      controlEnabled: this.controlEnabled,
      mode: this.state.mode,
      timelineTime: this.state.timelineTime,
      activeMediaId: active?.id || null,
      mediaList: this.state.mediaList.map((m) => ({
        id: m.id,
        name: m.displayName || m.name,
        path: m.path,
        width: m.width,
        height: m.height,
        fps: m.fps,
        duration: m.duration,
        status: m.status,
        skip: Boolean(m.skip),
        estimatedDuration: m.estimatedDuration,
        roughOutputPath: m.roughOutputPath,
        thumbnailCount: m.thumbnails?.length || 0,
      })),
      activeMediaDetail: active
        ? {
            id: active.id,
            name: active.displayName || active.name,
            path: active.path,
            duration: active.duration,
            width: active.width,
            height: active.height,
            transcript: active.transcript || [],
            highlights: active.highlights || [],
            timeline: active.timeline || null,
            keepSegments: active.keepSegments || [],
          }
        : null,
      roughConfig: this.state.roughConfig,
      fineConfig: this.state.fineConfig,
      recentAgentLogs: this.recentLogs.slice(0, 8),
    };
  }

  subscribe(res) {
    this.sseClients.add(res);
    res.write(
      `event: hello\ndata: ${JSON.stringify({
        version: this.version,
        controlStatus: this.getControlStatus(),
      })}\n\n`
    );
  }

  unsubscribe(res) {
    this.sseClients.delete(res);
  }

  broadcast(eventName, payload) {
    const text = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of this.sseClients) {
      try {
        res.write(text);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  /** 生成发给外部大模型（Antigravity/GPT/Claude/Cursor/Codex）即贴即用的接管口令 */
  getTakeoverPrompt(preset = 'all') {
    const authTip = this.authToken
      ? '- 本工作台已开启密钥校验，请求 Header 需附带：`Authorization: Bearer <你的接管密钥>`（或 `x-agent-token`）。'
      : '- 当前为本机免密直连模式，无需额外密钥。';

    const isCloudLead = this.computeMode !== 'studio_api';
    const computeRule = isCloudLead
      ? [
          '## 核心算力分工：以你（桌面端 AI）的云端算力为主导！',
          '- **思考、看片听片、审稿、分镜、生图/找图均由你的云端大模型亲自完成（零消耗工作台内部 API Key）**；',
          '- **本地工作台仅作为确定性执行引擎与自适应渲染器**：提供素材抽帧、音轨提取、多轨时间轴实时同步、ASS 字幕与 MP4 导出（自动匹配当前主机 GPU/CPU 硬件加速）。',
          '- 标准接管流：`studio_get_state` → `studio_prepare_cloud_context`（拿轻量音轨 MP3 + 关键帧截图 + 静音气口）→ **你用自身云端多模态能力完成逐字稿/NG判定/分镜策划，并用你自己的云端生图或联网找图产出 B-roll** → `studio_apply_cloud_plan`（一次性落盘同步时间轴与画布，支持传入 `localPath` / `imageUrl` / `imageBase64`）→ `studio_export_rough` / `studio_export_fine`。',
        ]
      : [
          '## 算力模式：协同工作台内部配置的多模型 API',
          '- 你可直接调度工作台内部已配置的 ASR/导演/生图接口，或叠加你自己的云端推理与生图结果一同推送给时间轴。',
        ];

    const commonHeader = [
      '【任务指令：立即接管「鹤诗的短视频剪辑工作台」并统一操控剪辑】',
      '你现在拥有本机「鹤诗的短视频剪辑工作台」的直接控制权。你的每一步操作都会实时同步刷新到工作台浏览器界面与剪映式多轨时间轴（http://127.0.0.1:5179）。',
      '',
      ...computeRule,
      '',
      '## 1. 接入方式（二选一，优先使用你具备的工具）',
      '- **方式 A · REST 接口（PowerShell / curl / Python / 脚本工具）**：',
      '  - 读取工作台当前状态：`GET http://127.0.0.1:3179/api/agent/state`',
      '  - 下发统一剪辑动作：`POST http://127.0.0.1:3179/api/agent/execute`（Content-Type: application/json，Body: `{"action":"<动作名>","args":{...},"caller":"<你的模型名>"}`）',
      '  - PowerShell 调用示例：`Invoke-RestMethod -Uri "http://127.0.0.1:3179/api/agent/execute" -Method Post -ContentType "application/json; charset=utf-8" -Body (\'{"action":"studio_get_state","args":{}}\')`',
      '- **方式 B · MCP 协议（若已挂载 MCP）**：',
      '  - HTTP MCP：`POST http://127.0.0.1:3179/mcp` | Stdio MCP：`node C:\\Users\\尚大剪辑\\.gemini\\antigravity\\scratch\\heshi-video-studio\\server\\mcp.mjs`',
      authTip,
      '',
      '## 2. 必须遵守的剪辑工作铁律',
      '1. **先读状态与云端上下文**：先调 `studio_get_state`；若有视频，再调 `studio_prepare_cloud_context` 提取轻量 16kHz 音轨、关键帧与静音区间供你直接分析。',
      '2. **不预设 IP 胶囊标文字**：保持 `showIpBadge: false`，除非我明确给你 IP 名字并要求开启。',
      '3. **不覆盖原素材**：粗剪与精剪导出均自动输出到独立成片目录，禁止改动源视频文件。',
      '4. **所见即所得反馈**：每轮关键调整后，简要向我汇报你剪了哪些片段、生成了哪些 B-roll、画布排版及最终成片路径。',
      '',
    ];

    if (preset === 'rough') {
      return [
        ...commonHeader,
        '## 3. 本轮接管目标：桌面 AI 云端审片 + 本地批量粗剪',
        '1. 若尚无素材，先调 `studio_import_media`（传 `targetPath`）导入视频（自动过滤 `._*`）。',
        '2. 调 `studio_prepare_cloud_context` 拿音频 MP3 与静音气口数据；用你自己的云端语音/推理能力转写逐字稿，并按「删场记报号、卡壳重拍删旧留新、保留有效问答」标红 NG 废条。',
        '3. 调 `studio_apply_cloud_plan`（`mode: "rough"`, `transcript`, `videoClips`）或 `studio_run_rough_cut_analyze` 把保留区间同步到工作台。',
        '4. 调 `studio_export_rough`（`denoiseStrength: "medium"`, `audioSmooth: true`）执行先剪后降噪防爆音导出，并汇报原时长→粗剪时长对照。',
      ].join('\n');
    }

    if (preset === 'fine') {
      return [
        ...commonHeader,
        '## 3. 本轮接管目标：桌面 AI 云端导演 + 云端生图 B-roll + 多轨精剪',
        '1. 调 `studio_get_state` 与 `studio_prepare_cloud_context` 获取当前视频的关键帧截图、轻量音轨 MP3 与静音分布。',
        '2. **由你的云端大脑亲自规划**：提炼 4~12 字顶部大标题、前 3s Hook、5~12 字语义断句逐字稿、1.3× 放大高亮词、推荐紧凑语速（如 `1.1`），并设计 2~5 处 B-roll 分镜。',
        '3. **由你的云端生图 / 联网找图能力产出高级感 B-roll 图片**（本地路径或 URL 或 Base64；如暂无法生图则传 `visualType: "info_card"` 由工作台生成高定暗金信息卡）。',
        '4. 一次调用 `studio_apply_cloud_plan` 将模式（`fine`）、画幅（如 `9:16`）、逐字稿、V1 变速切片、V2 B-roll（含入出点、画中画/全屏、画布坐标）、标题/Hook/关键词全部写入工作台实时预览。',
        '5. 确认无误后调 `studio_export_fine` 调用本机自适应硬件渲染输出 `.mp4` 与 `.srt`，并汇报成片路径。',
      ].join('\n');
    }

    return [
      ...commonHeader,
      '## 3. 全部 16 项可接管动作速查（`action`）',
      '- `studio_get_state`：获取工作台全部状态快照',
      '- `studio_prepare_cloud_context`：**【云端主导核心】** 提取当前视频轻量 16kHz 音轨 MP3、均匀关键帧截图与静音气口，供桌面 AI 云端看片听片',
      '- `studio_apply_cloud_plan`：**【云端主导核心】** 一次性将桌面 AI 云端产出的逐字稿、V1 切分变速、V2 B-roll（支持 `localPath`/`imageUrl`/`imageBase64`）、标题/Hook/关键词/画布坐标原子化写入并同步 UI',
      '- `studio_import_media`：`{ targetPath }` 导入视频/文件夹，或 `{ selectFileName }` 切换视频',
      '- `studio_set_mode`：`{ mode: "rough"|"fine", targetAspect: "9:16"|"3:4"|"16:9"|"original", visualStyle }`',
      '- `studio_run_rough_cut_analyze`：`{ noiseDb, minSilenceSec, keepGapSec, trimEdges, depthMode, syncToTimeline }`',
      '- `studio_edit_transcript`：`{ op: "set_segments"|"import_srt"|"transcribe_asr"|"detect_ng"|"toggle_ng", ... }`',
      '- `studio_timeline_split`：`{ timeSec }` 在指定秒数分割 V1 主视频轨',
      '- `studio_timeline_edit_v1`：`{ clipId, applyToAll, speed, muted, sourceStart, sourceEnd, deleted }`',
      '- `studio_timeline_edit_broll`：`{ op: "add"|"update"|"delete"|"clear", localPath, imageUrl, imageBase64, label, caption, start, end, displayMode, layout }`',
      '- `studio_ai_director_broll`：传入 `cloudPlan` 直接应用或触发工作台目录导演策划',
      '- `studio_set_overlay_layout`：`{ elementId: "title"|"hook"|"subtitle"|"ipBadge"|"progressBar"|"brollPip", xPct, yPct, scale, widthPct, heightPct }`',
      '- `studio_update_fine_config`：批量设置字幕预设、关键词、标题、Hook、进度条、背景、BGM 等',
      '- `studio_set_playhead`：`{ timeSec }` 移动播放头定位预览',
      '- `studio_export_rough` / `studio_export_fine`：触发粗剪或全多轨精剪渲染导出',
      '',
      '请先读取工作台当前状态并提取视频上下文，用你的云端算力规划方案后告诉我，然后直接执行接管剪辑！',
    ].join('\n');
  }
}

export const workspaceStore = new WorkspaceStore();
export { defaultOverlayLayout };
