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
      hasToken: Boolean(this.authToken),
      version: this.version,
      onlineUiClients: this.sseClients.size,
      recentLogs: this.recentLogs.slice(0, 15),
    };
  }

  setControlSettings({ controlEnabled, authToken }) {
    if (typeof controlEnabled === 'boolean') {
      this.controlEnabled = controlEnabled;
    }
    if (typeof authToken === 'string') {
      this.authToken = authToken.trim();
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

    const commonHeader = [
      '【任务指令：立即接管「鹤诗的短视频剪辑工作台」并统一操控剪辑】',
      '你现在拥有本机「鹤诗的短视频剪辑工作台」的直接控制权。你的每一步操作都会实时同步刷新到工作台浏览器界面与剪映式多轨时间轴（http://127.0.0.1:5179）。',
      '',
      '## 1. 接入方式（二选一，优先使用你具备的任意工具）',
      '- **方式 A · REST 接口（PowerShell / curl / Python / 脚本工具）**：',
      '  - 读取工作台当前状态：`GET http://127.0.0.1:3179/api/agent/state`',
      '  - 下发统一剪辑动作：`POST http://127.0.0.1:3179/api/agent/execute`（Content-Type: application/json，Body: `{"action":"<动作名>","args":{...},"caller":"<你的模型名>"}`）',
      '  - PowerShell 调用示例：`Invoke-RestMethod -Uri "http://127.0.0.1:3179/api/agent/execute" -Method Post -ContentType "application/json; charset=utf-8" -Body (\'{"action":"studio_get_state","args":{}}\')`',
      '- **方式 B · MCP 协议（若已挂载 MCP）**：',
      '  - HTTP MCP：`POST http://127.0.0.1:3179/mcp` | Stdio MCP：`node C:\\Users\\尚大剪辑\\.gemini\\antigravity\\scratch\\heshi-video-studio\\server\\mcp.mjs`',
      authTip,
      '',
      '## 2. 必须遵守的剪辑工作铁律',
      '1. **先读状态再动手**：第一动作先调用 `studio_get_state` 查看当前已导入视频、逐字稿、时间轴 V1/V2/T1/A1 与精剪配置。',
      '2. **不预设 IP 胶囊标文字**：保持 `showIpBadge: false`，除非我明确给你 IP 名字并要求开启。',
      '3. **不覆盖原素材**：粗剪与精剪导出均自动输出到独立成片目录，禁止改动源视频文件。',
      '4. **所见即所得反馈**：每轮关键调整后，简要向我汇报你改了哪些时间轴片段、B-roll、画布坐标及最终输出路径。',
      '',
    ];

    if (preset === 'rough') {
      return [
        ...commonHeader,
        '## 3. 本轮接管目标：自动化批量粗剪（去气口 + 清 NG + 降噪防爆音）',
        '1. 若工作台尚无素材，先调用 `studio_import_media`（传 `targetPath`）导入视频（自动过滤 `._*`）。',
        '2. 调用 `studio_set_mode` 切到 `rough` 模式。',
        '3. 如有需要，调用 `studio_edit_transcript`（`op: "transcribe_asr"` / `"import_srt"` / `"detect_ng"`）梳理并标红口误/场记报号/NG 重拍旧条。',
        '4. 调用 `studio_run_rough_cut_analyze` 检测气口（默认 `noiseDb: -32`, `keepGapSec: 0.25`, `trimEdges: true`, `syncToTimeline: true`）。',
        '5. 确认无误后调用 `studio_export_rough`（`denoiseStrength: "medium"`, `audioSmooth: true`）执行先剪后降噪防爆音导出，并汇报原时长→粗剪时长对照。',
      ].join('\n');
    }

    if (preset === 'fine') {
      return [
        ...commonHeader,
        '## 3. 本轮接管目标：AI 导演精剪 + 自动生成高级感 B-roll + 多轨包装',
        '1. 调用 `studio_get_state` 确认当前素材；若未导入则先调用 `studio_import_media`。',
        '2. 调用 `studio_set_mode` 切到 `fine` 模式，按需求设 `targetAspect`（如 `"9:16"`）与 `visualStyle`（`"black-gold"` / `"cyber-hud"` / `"editorial-minimal"` / `"documentary-film"`）。',
        '3. 若尚无逐字稿，先调用 `studio_edit_transcript`（转写或写入逐字稿）。',
        '4. 调用 `studio_ai_director_broll` 结合文案自动策划分镜并生成高级感 B-roll 铺入时间轴 V2 轨（可设 `applyRecommendedSpeed: true` 同步开启紧凑口播倍速）；也可用 `studio_timeline_edit_v1` 设置 `speed: 1.1` 或用 `studio_timeline_split` 在指定秒数分割片段。',
        '5. 按需要调用 `studio_update_fine_config`（如字幕预设、高亮词、标题、Hook、进度条）及 `studio_set_overlay_layout` 精调画布元素 `xPct/yPct/scale`。',
        '6. 确认效果后调用 `studio_export_fine` 编译多轨时间轴渲染输出 `.mp4` 与 `.srt`，并把成片路径汇报给我。',
      ].join('\n');
    }

    return [
      ...commonHeader,
      '## 3. 全部 14 项可接管动作速查（`action`）',
      '- `studio_get_state`：获取工作台全部状态快照',
      '- `studio_import_media`：`{ targetPath }` 导入视频/文件夹，或 `{ selectFileName }` 切换视频',
      '- `studio_set_mode`：`{ mode: "rough"|"fine", targetAspect: "9:16"|"3:4"|"16:9"|"original", visualStyle }`',
      '- `studio_run_rough_cut_analyze`：`{ noiseDb, minSilenceSec, keepGapSec, trimEdges, depthMode, syncToTimeline }`',
      '- `studio_edit_transcript`：`{ op: "set_segments"|"import_srt"|"transcribe_asr"|"detect_ng"|"toggle_ng", ... }`',
      '- `studio_timeline_split`：`{ timeSec }` 在指定秒数分割 V1 主视频轨',
      '- `studio_timeline_edit_v1`：`{ clipId, applyToAll, speed, muted, sourceStart, sourceEnd, deleted }`',
      '- `studio_timeline_edit_broll`：`{ op: "add"|"update"|"delete"|"clear", label, caption, prompt, start, end, displayMode, layout }`',
      '- `studio_ai_director_broll`：`{ visualStyle, applyRecommendedSpeed }` 一键结合文案策划并生成 B-roll 上轨',
      '- `studio_set_overlay_layout`：`{ elementId: "title"|"hook"|"subtitle"|"ipBadge"|"progressBar"|"brollPip", xPct, yPct, scale, widthPct, heightPct }`',
      '- `studio_update_fine_config`：批量设置字幕预设、关键词、标题、Hook、进度条、背景、BGM 等',
      '- `studio_set_playhead`：`{ timeSec }` 移动播放头定位预览',
      '- `studio_export_rough` / `studio_export_fine`：触发粗剪或全多轨精剪渲染导出',
      '',
      '请先读取工作台当前状态，告诉我你看到了什么素材，并按我接下来的具体要求开始接管剪辑！',
    ].join('\n');
  }
}

export const workspaceStore = new WorkspaceStore();
export { defaultOverlayLayout };
