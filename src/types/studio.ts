export type WorkflowMode = 'rough' | 'fine';

export type AspectRatioTarget = 'original' | '9:16' | '16:9' | '3:4';

export type VisualStyleId =
  | 'black-gold'
  | 'cyber-hud'
  | 'editorial-minimal'
  | 'documentary-film';

export type OverlayElementId =
  | 'title'
  | 'hook'
  | 'subtitle'
  | 'ipBadge'
  | 'progressBar'
  | 'brollPip';

export interface OverlayBoxTransform {
  xPct: number;
  yPct: number;
  scale: number;
  widthPct?: number;
  heightPct?: number;
}

export type OverlayLayoutMap = Record<OverlayElementId, OverlayBoxTransform>;

export interface TranscriptSegment {
  id: string;
  start: number;
  end: number;
  text: string;
  isNg: boolean;
  ngReason?: string;
  keywords?: string[];
}

export interface TimeRange {
  start: number;
  end: number;
  reason?: string;
}

export interface HighlightClip {
  id: string;
  title: string;
  hookText: string;
  start: number;
  end: number;
  score: number;
  hookScore: number;
  densityScore: number;
  reason: string;
  selected?: boolean;
}

/** V1 主视频轨道片段（支持切分、删段、局部变速、修剪边缘、静音） */
export interface VideoTrackClip {
  id: string;
  label: string;
  sourceStart: number;
  sourceEnd: number;
  speed: number; // 0.8 ~ 1.5，支持剪映同款 1.1x 紧凑语速
  muted?: boolean;
  deleted?: boolean;
}

/** V2 B-roll / 画中画 / AI 视觉卡片轨道片段 */
export interface BrollTrackClip {
  id: string;
  label: string;
  caption?: string;
  prompt?: string;
  path: string;
  fileName?: string;
  start: number; // 时间轴入点(s)
  end: number;   // 时间轴出点(s)
  displayMode: 'pip' | 'fullscreen';
  visualType: 'ai_image' | 'info_card' | 'uploaded';
  source?: 'ai_image' | 'info_card' | 'uploaded';
  fallbackReason?: string;
  kenBurns: boolean;
  layout: OverlayBoxTransform;
  status: 'planned' | 'generating' | 'ready' | 'error';
}

export interface TrackControl {
  locked: boolean;
  hidden: boolean;
  muted: boolean;
}

export interface TimelineState {
  videoClips: VideoTrackClip[];
  brollClips: BrollTrackClip[];
  bgmOffsetSec: number;
  tracks: {
    t1: TrackControl;
    v2: TrackControl;
    v1: TrackControl;
    a1: TrackControl;
  };
}

export type SelectedTimelineEntity =
  | { track: 'v1'; id: string }
  | { track: 'v2'; id: string }
  | { track: 't1'; id: string }
  | { track: 'a1'; id: string }
  | null;

export interface MediaItem {
  id: string;
  path: string;
  name: string;
  displayName?: string;
  ext: string;
  dir: string;
  sizeBytes: number;
  duration: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string | null;
  hasAudio: boolean;
  colorSpace: 'SDR' | 'HDR';
  aspectLabel: string;

  skip?: boolean;
  status: 'pending' | 'analyzed' | 'exporting' | 'done' | 'error';
  silences?: TimeRange[];
  keepSegments?: TimeRange[];
  removedSegments?: TimeRange[];
  estimatedDuration?: number;
  savedDuration?: number;
  transcript?: TranscriptSegment[];
  highlights?: HighlightClip[];
  thumbnails?: string[];
  waveform?: number[];
  timeline?: TimelineState;
  roughOutputPath?: string;
  roughOutputDuration?: number;
  errorMessage?: string;
}

export interface RoughCutConfig {
  depthMode: 'silence_and_ng' | 'silence_only';
  noiseDb: number;
  minSilenceSec: number;
  keepGapSec: number;
  trimEdges: boolean;
  denoiseStrength: 'off' | 'light' | 'medium' | 'strong';
  audioSmooth: boolean;
  resolutionCap: 'original' | '1080p';
  outputDir: string;
  batchSize: number;
}

export interface FineCutConfig {
  targetAspect: AspectRatioTarget;
  visualStyle: VisualStyleId;
  bgMode: 'auto-dynamic' | 'blur' | 'solid';
  enableAutoZoom: boolean;
  zoomStrength: number;
  zoomIntervalSec: number;
  brollPath: string | null;
  brollName: string | null;
  brollStart: number;
  brollEnd: number;
  bgmPath: string | null;
  bgmName: string | null;
  bgmVolume: number;
  bgmDucking: boolean;
  subtitlePresetId: string;
  highlightWords: string[];
  enableKeywordBoost: boolean;
  enableLineSplit: boolean;
  showTitle: boolean;
  titleText: string;
  showHook: boolean;
  hookText: string;
  hookDurationSec: number;
  // 严格不预设 IP 文字，默认关闭，每次可自选是否添加
  showIpBadge: boolean;
  ipBadgeText: string;
  showProgressBar: boolean;
  progressStyle: 'minimal' | 'chapters';
  chapterCount: number;
  exportSrt: boolean;
  outputDir: string;
  overlayLayout: OverlayLayoutMap;
}

export type ModelRoleKey = 'asr' | 'director' | 'imageGen' | 'polish';

export interface ModelRoleConfig {
  provider: string;
  useShared: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AiSettings {
  sharedGateway: {
    enabled: boolean;
    baseUrl: string;
    apiKey: string;
  };
  asr: ModelRoleConfig;
  director: ModelRoleConfig;
  imageGen: ModelRoleConfig;
  polish: ModelRoleConfig;
  preferredEncoder: string;
}

export interface RuntimeHealth {
  ok: boolean;
  ffmpegVersion: string;
  gpuNames?: string[];
  primaryGpu?: string;
  encoders: string[];
  preferredEncoder: string;
  encoderSummary?: string;
  hasBuiltinDynamicBg: boolean;
}

export interface JobState {
  id: string;
  type: string;
  status: 'running' | 'done' | 'error';
  progress: number;
  message: string;
  result?: {
    results: any[];
    failures: any[];
  };
  error?: string | null;
}
