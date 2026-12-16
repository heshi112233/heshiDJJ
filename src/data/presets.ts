import {
  AiSettings,
  AspectRatioTarget,
  FineCutConfig,
  ModelRoleKey,
  OverlayLayoutMap,
  RoughCutConfig,
  TimelineState,
  VisualStyleId,
} from '../types/studio';

export interface SubtitlePresetMeta {
  id: string;
  name: string;
  badge: string;
  primaryColor: string;
  highlightColor: string;
  outlineColor: string;
  hasBox?: boolean;
  boxBg?: string;
}

export const SUBTITLE_PRESETS: SubtitlePresetMeta[] = [
  {
    id: 'black-gold',
    name: '黑金财经',
    badge: '默认推荐',
    primaryColor: '#FFFFFF',
    highlightColor: '#FFD524',
    outlineColor: '#111111',
  },
  {
    id: 'warm-pop',
    name: '暖黄波普',
    badge: '高留存',
    primaryColor: '#FFE135',
    highlightColor: '#FF4D4F',
    outlineColor: '#18181B',
  },
  {
    id: 'neon-cyan',
    name: '荧光爆点',
    badge: '科技AI',
    primaryColor: '#F4F4F5',
    highlightColor: '#22D3EE',
    outlineColor: '#09090B',
  },
  {
    id: 'minimal-white',
    name: '极简白字',
    badge: '高级感',
    primaryColor: '#FFFFFF',
    highlightColor: '#FBBF24',
    outlineColor: '#27272A',
  },
  {
    id: 'alert-red',
    name: '红黑警示',
    badge: '强冲突',
    primaryColor: '#FFFFFF',
    highlightColor: '#FF3B30',
    outlineColor: '#18181B',
  },
  {
    id: 'bilingual-pro',
    name: '黑底条卡',
    badge: '干货盘点',
    primaryColor: '#FFFFFF',
    highlightColor: '#FACC15',
    outlineColor: '#000000',
    hasBox: true,
    boxBg: 'rgba(24,24,27,0.82)',
  },
];

export const VISUAL_STYLES: {
  id: VisualStyleId;
  name: string;
  desc: string;
  accentHex: string;
}[] = [
  {
    id: 'black-gold',
    name: '黑金商业大片',
    desc: '暗曜黑底 + 香槟金高光质感',
    accentHex: '#FBBF24',
  },
  {
    id: 'cyber-hud',
    name: '赛博科技 HUD',
    desc: '深空蓝 + 霓虹青全息视效',
    accentHex: '#22D3EE',
  },
  {
    id: 'editorial-minimal',
    name: '极简杂志编辑',
    desc: '冷灰留白 + 高级美术馆布光',
    accentHex: '#F59E0B',
  },
  {
    id: 'documentary-film',
    name: '纪实电影质感',
    desc: '35mm 胶片青橙对比叙事感',
    accentHex: '#FB923C',
  },
];

export interface GitHubWorkflowPreset {
  id: string;
  repoRef: string;
  name: string;
  desc: string;
  patch: Partial<FineCutConfig>;
}

export const GITHUB_FINECUT_PRESETS: GitHubWorkflowPreset[] = [
  {
    id: 'autoclip-viral',
    repoRef: 'AutoClip + OpenShorts',
    name: '高光切片爆款流',
    desc: '9:16 夹心重构图 + 开场 3s Hook 字卡 + 荧光高亮字幕 + BGM 自动闪避',
    patch: {
      targetAspect: '9:16',
      visualStyle: 'black-gold',
      bgMode: 'auto-dynamic',
      enableAutoZoom: true,
      zoomStrength: 0.12,
      subtitlePresetId: 'warm-pop',
      enableKeywordBoost: true,
      enableLineSplit: true,
      showTitle: true,
      showHook: true,
      hookDurationSec: 3,
      showProgressBar: true,
      progressStyle: 'minimal',
    },
  },
  {
    id: 'videolingo-broll',
    repoRef: 'VideoLingo + AutoBroll',
    name: '高定语义口播流',
    desc: '单行 12 字语义断句 + 关键词 1.3× 放大 + 呼吸推拉景别 + 极简底栏',
    patch: {
      targetAspect: '9:16',
      visualStyle: 'editorial-minimal',
      bgMode: 'blur',
      enableAutoZoom: true,
      zoomStrength: 0.1,
      subtitlePresetId: 'black-gold',
      enableKeywordBoost: true,
      enableLineSplit: true,
      showTitle: true,
      showHook: false,
      showProgressBar: true,
      progressStyle: 'minimal',
    },
  },
  {
    id: 'hyperframes-hud',
    repoRef: 'HyperFrames HUD',
    name: '深度解说包装流',
    desc: '程序化顶部主题大标题 + 章节分段进度条 + 3s 冲击字卡 + 科技霓虹',
    patch: {
      targetAspect: '9:16',
      visualStyle: 'cyber-hud',
      bgMode: 'auto-dynamic',
      enableAutoZoom: true,
      zoomStrength: 0.14,
      subtitlePresetId: 'neon-cyan',
      enableKeywordBoost: true,
      enableLineSplit: true,
      showTitle: true,
      showHook: true,
      hookDurationSec: 3,
      showProgressBar: true,
      progressStyle: 'chapters',
      chapterCount: 4,
    },
  },
];

export const PROVIDER_PRESETS: Record<
  ModelRoleKey,
  { id: string; label: string; provider: string; baseUrl: string; model: string }[]
> = {
  asr: [
    { id: 'groq-whisper', label: 'Groq Whisper V3 Turbo (极速)', provider: 'openai', baseUrl: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3-turbo' },
    { id: 'openai-whisper', label: 'OpenAI Whisper-1 / 中转站', provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'whisper-1' },
    { id: 'silicon-asr', label: '硅基流动 SenseVoiceSmall', provider: 'openai', baseUrl: 'https://api.siliconflow.cn/v1', model: 'FunAudioLLM/SenseVoiceSmall' },
  ],
  director: [
    { id: 'deepseek-r1', label: 'DeepSeek-R1 / V3 强推理导演', provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    { id: 'ark-doubao', label: '火山方舟 豆包 1.5 Pro', provider: 'openai', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-1-5-pro-32k-250115' },
    { id: 'openai-4o', label: 'OpenAI GPT-4o / 聚合中转', provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
    { id: 'silicon-qwen', label: '硅基流动 Qwen2.5-72B', provider: 'openai', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-72B-Instruct' },
  ],
  imageGen: [
    { id: 'ark-seedream', label: '火山方舟 即梦 Seedream', provider: 'openai', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seedream-3-0-t2i-250415' },
    { id: 'silicon-flux', label: '硅基流动 FLUX.1-schnell', provider: 'openai', baseUrl: 'https://api.siliconflow.cn/v1', model: 'black-forest-labs/FLUX.1-schnell' },
    { id: 'openai-img', label: 'OpenAI GPT-Image-1 / 中转', provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-image-1' },
    { id: 'gemini-img', label: 'Google Gemini 原生图像', provider: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash-image' },
  ],
  polish: [
    { id: 'deepseek-chat', label: 'DeepSeek-V3 高速精修', provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    { id: 'openai-mini', label: 'GPT-4o-mini / 聚合中转', provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    { id: 'silicon-qwen7b', label: '硅基流动 Qwen2.5-7B', provider: 'openai', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct' },
  ],
};

export function createDefaultAiSettings(): AiSettings {
  return {
    sharedGateway: {
      enabled: false,
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
    },
    asr: {
      provider: 'openai',
      useShared: true,
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: '',
      model: 'whisper-large-v3-turbo',
    },
    director: {
      provider: 'openai',
      useShared: true,
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      model: 'deepseek-chat',
    },
    imageGen: {
      provider: 'openai',
      useShared: true,
      baseUrl: 'https://api.siliconflow.cn/v1',
      apiKey: '',
      model: 'black-forest-labs/FLUX.1-schnell',
    },
    polish: {
      provider: 'openai',
      useShared: true,
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      model: 'deepseek-chat',
    },
    preferredEncoder: 'h264_nvenc',
  };
}

export function createDefaultOverlayLayout(aspect: AspectRatioTarget = '9:16'): OverlayLayoutMap {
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

export function createInitialTimeline(duration = 10, name = '主视频'): TimelineState {
  const safeDur = Math.max(0.5, Number(duration) || 10);
  return {
    videoClips: [
      {
        id: 'vclip_1',
        label: name,
        sourceStart: 0,
        sourceEnd: safeDur,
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

export const DEFAULT_ROUGH_CUT_CONFIG: RoughCutConfig = {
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
};

export function createDefaultFineCutConfig(): FineCutConfig {
  return {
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
    // 严格遵守：不预设 IP 胶囊标文字，默认关闭，每次可选择是否添加
    showIpBadge: false,
    ipBadgeText: '',
    showProgressBar: true,
    progressStyle: 'minimal',
    chapterCount: 4,
    exportSrt: true,
    outputDir: '',
    overlayLayout: createDefaultOverlayLayout('9:16'),
  };
}

export const OVERLAY_ELEMENT_LABELS: Record<keyof OverlayLayoutMap, string> = {
  title: '顶部主题大标题',
  hook: '开场 3s Hook 卡',
  subtitle: '动态字幕区',
  ipBadge: '可选 IP 胶囊标',
  progressBar: '底部动态进度条',
  brollPip: 'B-roll 画中画窗',
};

/** 静态托管模式下兜底生成即拷即用接管口令（默认以桌面 AI 云端算力为主导） */
export function buildStaticTakeoverPrompt(preset: 'all' | 'fine' | 'rough' = 'all'): string {
  const base = [
    '【任务指令：立即接管「鹤诗的短视频剪辑工作台」并统一操控剪辑】',
    '你现在拥有本机「鹤诗的短视频剪辑工作台」的直接控制权（需确保本机已双击 start-studio.bat 启动端口 3179）。',
    '## 核心算力分工：以你（桌面端 AI）的云端算力为主导！',
    '- 思考、看片听片、审稿、分镜策划、B-roll 生图/找图由你的云端大模型亲自完成（零消耗工作台内部 API Key）；工作台只负责本地确定性执行与 RTX 3060 渲染。',
    '- 读取状态：`GET http://127.0.0.1:3179/api/agent/state`',
    '- 执行动作：`POST http://127.0.0.1:3179/api/agent/execute`（Body: `{"action":"<动作名>","args":{...},"caller":"<你的模型名>"}`）',
    '- HTTP MCP：`POST http://127.0.0.1:3179/mcp`',
    '工作铁律：1) 先调 studio_get_state 与 studio_prepare_cloud_context 提取轻量音轨与关键帧；2) 用你的云端大脑规划并调用 studio_apply_cloud_plan 一键落盘；3) 不预设 IP 胶囊标文字（保持 showIpBadge: false）；4) 不覆盖源素材。',
  ];
  if (preset === 'rough') {
    base.push('本轮重点：studio_import_media -> studio_prepare_cloud_context -> 云端标红 NG 后调 studio_apply_cloud_plan -> studio_export_rough。');
  } else if (preset === 'fine') {
    base.push('本轮重点：studio_prepare_cloud_context -> 云端规划标题/Hook/逐字稿/B-roll 并云端生图 -> studio_apply_cloud_plan(mode: "fine", brollItems) -> studio_export_fine。');
  } else {
    base.push('全部16项工具：studio_get_state, studio_prepare_cloud_context, studio_apply_cloud_plan, studio_import_media, studio_set_mode, studio_run_rough_cut_analyze, studio_edit_transcript, studio_timeline_split, studio_timeline_edit_v1, studio_timeline_edit_broll, studio_ai_director_broll, studio_set_overlay_layout, studio_update_fine_config, studio_set_playhead, studio_export_rough, studio_export_fine。');
  }
  return base.join('\n');
}
