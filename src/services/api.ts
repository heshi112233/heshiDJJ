import {
  AiSettings,
  AspectRatioTarget,
  BrollTrackClip,
  JobState,
  ModelRoleKey,
  RuntimeHealth,
  VisualStyleId,
} from '../types/studio';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export async function fetchHealth(): Promise<RuntimeHealth> {
  return requestJson<RuntimeHealth>('/api/health');
}

export async function scanMediaDirectory(targetPath: string) {
  return requestJson<{ rootDir: string; items: any[]; skippedHidden: string[]; errors: any[] }>(
    '/api/media/scan',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetPath }),
    }
  );
}

export async function fetchTimelineAssets(filePath: string, mediaId?: string) {
  return requestJson<{ duration: number; thumbnails: string[]; waveform: number[] }>(
    '/api/media/timeline-assets',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath, mediaId }),
    }
  );
}

export async function uploadMediaFiles(files: File[], kind: 'video' | 'audio' | 'image' | 'any' = 'video') {
  const formData = new FormData();
  formData.append('kind', kind);
  files.forEach((f) => formData.append('files', f));
  const res = await fetch('/api/media/upload', { method: 'POST', body: formData });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || '上传失败');
  return data as { items: any[]; skipped: string[] };
}

export function getMediaStreamUrl(filePath: string) {
  return `/api/media/stream?path=${encodeURIComponent(filePath)}`;
}

export function getMediaDownloadUrl(filePath: string) {
  return `/api/media/download?path=${encodeURIComponent(filePath)}`;
}

export async function openFolderInExplorer(targetPath: string) {
  return requestJson<{ ok: boolean }>('/api/media/open-folder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: targetPath }),
  });
}

export async function analyzeRoughCut(payload: {
  filePath: string;
  noiseDb: number;
  minSilenceSec: number;
  keepGapSec: number;
  trimEdges: boolean;
  excludedRanges?: { start: number; end: number; reason?: string }[];
}) {
  return requestJson<{
    silences: { start: number; end: number }[];
    keepSegments: { start: number; end: number }[];
    removedSegments: { start: number; end: number; reason?: string }[];
    originalDuration: number;
    estimatedDuration: number;
    savedDuration: number;
  }>('/api/rough-cut/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function transcribeMedia(payload: { filePath?: string; srtText?: string; aiConfig?: AiSettings }) {
  return requestJson<{ segments: any[]; source: string }>('/api/rough-cut/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function detectNgInTranscript(payload: { segments: any[]; aiConfig: AiSettings }) {
  return requestJson<{ ngIds: string[]; reasons: Record<string, string>; mode: string; modelUsed?: string }>(
    '/api/rough-cut/detect-ng',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function startRoughCutExport(payload: any) {
  return requestJson<{ jobId: string }>('/api/rough-cut/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function analyzeFineCutHighlights(payload: {
  segments: any[];
  totalDuration: number;
  aiConfig: AiSettings;
}) {
  return requestJson<{ clips: any[]; mode: string; modelUsed?: string }>('/api/fine-cut/highlights', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function extractFineCutKeywords(payload: { segments: any[]; aiConfig: AiSettings }) {
  return requestJson<{ keywords: string[]; mode: string; modelUsed?: string }>('/api/fine-cut/auto-keywords', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function requestDirectorPlan(payload: {
  segments: any[];
  totalDuration: number;
  visualStyle: VisualStyleId;
  targetAspect: AspectRatioTarget;
  aiConfig: AiSettings;
}) {
  return requestJson<{
    mode: string;
    modelUsed?: string;
    titleText: string;
    hookText: string;
    recommendedSpeed: number;
    highlightWords: string[];
    brollPlans: any[];
  }>('/api/fine-cut/director-plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function generateBrollBatch(payload: {
  plans: any[];
  visualStyle: VisualStyleId;
  targetAspect: AspectRatioTarget;
  aiConfig: AiSettings;
}) {
  return requestJson<{ items: BrollTrackClip[] }>('/api/fine-cut/generate-broll', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function testModelConnection(role: ModelRoleKey, aiConfig: AiSettings) {
  return requestJson<{ ok: boolean; message: string }>('/api/fine-cut/test-model', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, aiConfig }),
  });
}

export async function startFineCutExport(payload: any) {
  return requestJson<{ jobId: string }>('/api/fine-cut/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function subscribeJobEvents(jobId: string, onUpdate: (job: JobState) => void) {
  const es = new EventSource(`/api/jobs/${encodeURIComponent(jobId)}/events`);
  es.onmessage = (ev) => {
    try {
      const data = JSON.parse(ev.data) as JobState;
      onUpdate(data);
      if (data.status === 'done' || data.status === 'error') {
        es.close();
      }
    } catch {
      // 忽略解析异常
    }
  };
  es.onerror = () => {
    es.close();
  };
  return () => es.close();
}

export function formatDurationSec(sec: number) {
  const safe = Math.max(0, Number(sec) || 0);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths}`;
}

export function formatBytes(bytes: number) {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type ComputeLeadMode = 'desktop_cloud' | 'studio_api';

export interface AgentControlStatus {
  controlEnabled: boolean;
  computeMode: ComputeLeadMode;
  hasToken: boolean;
  version: number;
  onlineUiClients: number;
  recentLogs: { id: string; timestamp: string; caller: string; action: string; summary: string }[];
}

export async function syncWorkspaceToServer(payload: any) {
  return requestJson<{ ok: boolean; version: number }>('/api/agent/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function fetchAgentControlStatus() {
  return requestJson<AgentControlStatus>('/api/agent/control');
}

export async function updateAgentControlSettings(payload: {
  controlEnabled?: boolean;
  authToken?: string;
  computeMode?: ComputeLeadMode;
}) {
  return requestJson<AgentControlStatus>('/api/agent/control', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export type TakeoverPreset = 'all' | 'fine' | 'rough';

export async function fetchTakeoverPrompt(preset: TakeoverPreset = 'all') {
  return requestJson<{ preset: TakeoverPreset; hasToken: boolean; prompt: string }>(
    `/api/agent/takeover-prompt?preset=${encodeURIComponent(preset)}`
  );
}

export function subscribeAgentEvents(callbacks: {
  onStateUpdate?: (payload: { version: number; state: any; log?: any; controlStatus?: AgentControlStatus }) => void;
  onControlStatus?: (status: AgentControlStatus) => void;
}) {
  const es = new EventSource('/api/agent/events');
  es.addEventListener('hello', (ev: MessageEvent) => {
    try {
      const data = JSON.parse(ev.data);
      if (data.controlStatus) callbacks.onControlStatus?.(data.controlStatus);
    } catch {}
  });
  es.addEventListener('agent_state_update', (ev: MessageEvent) => {
    try {
      callbacks.onStateUpdate?.(JSON.parse(ev.data));
    } catch {}
  });
  es.addEventListener('control_status', (ev: MessageEvent) => {
    try {
      callbacks.onControlStatus?.(JSON.parse(ev.data));
    } catch {}
  });
  return () => es.close();
}
