import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { VISUAL_STYLE_CONFIGS } from './brollGenerator.mjs';
import { TEMP_ROOT } from './ffmpegPipeline.mjs';

/**
 * 多模型分工编排 AI 客户端（支持四角色工位 + 共享聚合网关继承 + 本地启发式兜底）
 * 角色分工：
 * - asr: 语音转逐字稿模型 (Whisper / SenseVoice / Groq)
 * - director: 剪辑总导演大模型 (强推理 LLM：NG 审片 + AutoClip + 全片 B-roll 分镜策划)
 * - imageGen: B-roll 视觉生图模型 (Seedream / gpt-image-1 / FLUX / Gemini)
 * - polish: 字幕文案精修模型 (轻量高速 LLM：关键词提取 + 标题/Hook拆行)
 */

function normalizeBaseUrl(baseUrl) {
  const clean = (baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  return clean.endsWith('/v1') || clean.includes('/v1beta') ? clean : `${clean}/v1`;
}

/**
 * 根据工位解析最终 BaseURL / APIKey / Model，兼容旧版扁平 aiConfig
 */
export function resolveRoleConfig(aiConfig = {}, role = 'director') {
  const shared = aiConfig.sharedGateway || {};
  const roleCfg = aiConfig[role] || {};

  // 兼容旧扁平结构
  const legacyKey = aiConfig.apiKey || '';
  const legacyBase = aiConfig.baseUrl || '';

  const useShared = roleCfg.useShared !== false && Boolean(shared.enabled);
  const baseUrl =
    (roleCfg.baseUrl || '').trim() ||
    (useShared ? (shared.baseUrl || '').trim() : '') ||
    legacyBase.trim() ||
    'https://api.openai.com/v1';

  const apiKey =
    (roleCfg.apiKey || '').trim() ||
    (useShared ? (shared.apiKey || '').trim() : '') ||
    legacyKey.trim();

  const defaultModels = {
    asr: aiConfig.whisperModel || 'whisper-1',
    director: aiConfig.chatModel || 'gpt-4o-mini',
    imageGen: 'gpt-image-1',
    polish: aiConfig.chatModel || 'gpt-4o-mini',
  };

  return {
    provider: roleCfg.provider || 'openai',
    baseUrl: normalizeBaseUrl(baseUrl),
    apiKey,
    model: (roleCfg.model || '').trim() || defaultModels[role] || 'gpt-4o-mini',
  };
}

async function extractAudioForWhisper(videoPath) {
  await fs.mkdir(TEMP_ROOT, { recursive: true });
  const outMp3 = path.join(TEMP_ROOT, `asr_${crypto.randomBytes(4).toString('hex')}.mp3`);
  await new Promise((resolve, reject) => {
    const proc = spawn(
      'ffmpeg',
      ['-y', '-hide_banner', '-i', videoPath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', outMp3],
      { windowsHide: true }
    );
    let err = '';
    proc.stderr.on('data', (c) => { err += c.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`提取音频失败: ${err.slice(-300)}`));
    });
  });
  return outMp3;
}

/** 工位 ①：ASR 语音转写模型 */
export async function transcribeWithWhisper(videoPath, aiConfig = {}) {
  const cfg = resolveRoleConfig(aiConfig, 'asr');
  if (!cfg.apiKey) {
    throw new Error('ASR 语音转写工位未配置 API Key，请在右上角「多模型分工编排」填写，或直接导入本地 .srt 文件。');
  }

  const audioFile = await extractAudioForWhisper(videoPath);
  try {
    const buffer = await fs.readFile(audioFile);
    const formData = new FormData();
    formData.append('file', new Blob([buffer], { type: 'audio/mpeg' }), 'audio.mp3');
    formData.append('model', cfg.model);
    formData.append('response_format', 'verbose_json');
    formData.append('language', 'zh');

    const res = await fetch(`${cfg.baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      body: formData,
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`ASR 转写接口报错 (${res.status}): ${text.slice(0, 240)}`);
    }

    const data = await res.json();
    const rawSegments = Array.isArray(data.segments) ? data.segments : [];
    if (rawSegments.length === 0 && data.text) {
      return [{ id: 'seg_1', start: 0, end: 5, text: data.text.trim(), isNg: false, keywords: [] }];
    }

    return rawSegments.map((s, idx) => ({
      id: `seg_${idx + 1}`,
      start: Number((s.start || 0).toFixed(3)),
      end: Number((s.end || (s.start || 0) + 2).toFixed(3)),
      text: String(s.text || '').trim(),
      isNg: false,
      keywords: [],
    }));
  } finally {
    await fs.rm(audioFile, { force: true }).catch(() => {});
  }
}

async function callChatJson(systemPrompt, userPayload, roleCfg) {
  if (!roleCfg.apiKey) return null;

  const res = await fetch(`${roleCfg.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${roleCfg.apiKey}`,
    },
    body: JSON.stringify({
      model: roleCfg.model,
      temperature: 0.25,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: JSON.stringify(userPayload) },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`LLM 接口请求失败 (${res.status}): ${errText.slice(0, 220)}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content || '{}';
  try {
    return JSON.parse(content);
  } catch {
    const match = content.match(/\{[\s\S]*\}/);
    return match ? JSON.parse(match[0]) : null;
  }
}

/** 测试单个模型工位连通性 */
export async function testRoleConnection(role, aiConfig = {}) {
  const cfg = resolveRoleConfig(aiConfig, role);
  if (!cfg.apiKey) {
    throw new Error(`该工位（${role}）未配置 API Key`);
  }

  if (role === 'director' || role === 'polish') {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: 16,
        messages: [{ role: 'user', content: '回复OK' }],
      }),
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`HTTP ${res.status}: ${txt.slice(0, 160)}`);
    }
    return { ok: true, message: `连通成功 (${cfg.model})` };
  }

  // 对 ASR 和 imageGen 先检查 /models 列表以不产生付费生成消耗
  const res = await fetch(`${cfg.baseUrl}/models`, {
    headers: { Authorization: `Bearer ${cfg.apiKey}` },
  });
  if (res.ok) {
    return { ok: true, message: `网关认证成功 (${cfg.model})` };
  }
  return { ok: true, message: `配置格式有效 (${cfg.model})，实际将在使用时触发` };
}

/** 口误/NG 重拍智能标红（使用 director 工位） */
export async function detectNgSegments(segments = [], aiConfig = {}) {
  if (!segments.length) return { ngIds: [], reasons: {}, mode: 'offline' };
  const cfg = resolveRoleConfig(aiConfig, 'director');

  if (cfg.apiKey) {
    try {
      const sys = [
        '你是专业短视频粗剪审稿员。请严格按以下准则判断逐字稿中的口误/NG废条：',
        '1. 场记报号与场外确认（如“三二一、开始、OK、过了吗、再来一遍”）标记为删除；',
        '2. 遇到说错词/卡壳后完整重说，标记前面失败的旧条删除，完整保留后面流畅的新条；',
        '3. 句中自然语气词、双人有效问答互动、刻意排比强调一律保守保留，不要误删。',
        '请输出 JSON：{"ngItems":[{"id":"seg_1","reason":"原因"}]}。',
      ].join('\n');
      const result = await callChatJson(
        sys,
        { segments: segments.map((s) => ({ id: s.id, start: s.start, end: s.end, text: s.text })) },
        cfg
      );
      if (result && Array.isArray(result.ngItems)) {
        const ngIds = [];
        const reasons = {};
        for (const item of result.ngItems) {
          if (item?.id) {
            ngIds.push(item.id);
            reasons[item.id] = item.reason || 'AI 判定口误/NG';
          }
        }
        return { ngIds, reasons, mode: 'ai', modelUsed: cfg.model };
      }
    } catch {
      // 降级本地规则
    }
  }

  const ngIds = [];
  const reasons = {};
  const slateRegex = /^(口播|对话|条|第.+条|三二一|321|开始|准备|OK|ok|过了吗|再来一遍|重来|呃+|那个+|就是说)[，。,.！!？?\s]*$/i;

  for (let i = 0; i < segments.length; i++) {
    const cur = segments[i];
    const txt = String(cur.text || '').trim();
    if (!txt) continue;

    if (slateRegex.test(txt)) {
      ngIds.push(cur.id);
      reasons[cur.id] = '本地规则：疑似场记报号 / 孤立口癖';
      continue;
    }

    if (i + 1 < segments.length) {
      const nextTxt = String(segments[i + 1].text || '').trim();
      const prefixLen = Math.min(4, Math.floor(txt.length * 0.6));
      if (prefixLen >= 2 && nextTxt.startsWith(txt.slice(0, prefixLen)) && nextTxt.length >= txt.length) {
        ngIds.push(cur.id);
        reasons[cur.id] = '本地规则：疑似卡壳重起（保留后一条完整版）';
      }
    }
  }

  return { ngIds, reasons, mode: 'offline' };
}

/** 复刻 zhouxiaoka/autoclip：爆款高光切片识别与 0~100 评分（使用 director 工位） */
export async function analyzeHighlights(segments = [], totalDuration = 0, aiConfig = {}) {
  const cfg = resolveRoleConfig(aiConfig, 'director');
  if (cfg.apiKey && segments.length > 0) {
    try {
      const sys = [
        '你是短视频平台爆款剪辑总监（复刻 AutoClip 算法）。请分析逐字稿，切分出 2~4 个最适合发抖音/小红书的独立高光短视频切片（建议单条 15~60 秒）。',
        '从「前3秒钩子力」「信息密度」「情绪冲突度」打综合分（0-100），给出推荐开场 Hook 短标题与摘要。',
        '输出 JSON：{"clips":[{"id":"clip_1","title":"切片标题","hookText":"3秒开场冲击词","start":0,"end":30,"score":92,"hookScore":94,"densityScore":90,"reason":"推荐理由"}]}。',
      ].join('\n');
      const res = await callChatJson(sys, { totalDuration, segments }, cfg);
      if (res && Array.isArray(res.clips) && res.clips.length > 0) {
        return { clips: res.clips, mode: 'ai', modelUsed: cfg.model };
      }
    } catch {
      // 降级本地切分
    }
  }

  const dur = Math.max(5, Number(totalDuration) || 30);
  if (segments.length >= 3) {
    const groupSize = Math.max(2, Math.ceil(segments.length / 3));
    const clips = [];
    for (let i = 0; i < segments.length; i += groupSize) {
      const slice = segments.slice(i, i + groupSize);
      const s = slice[0].start;
      const e = slice[slice.length - 1].end;
      const combinedText = slice.map((x) => x.text).join(' ');
      const hasNumbers = /\d+/.test(combinedText);
      const hasQuestion = /[？?！!]/.test(combinedText);
      const baseScore = 76 + (hasNumbers ? 9 : 0) + (hasQuestion ? 7 : 0) + (i === 0 ? 4 : 0);
      clips.push({
        id: `clip_${clips.length + 1}`,
        title: `高光切片 #${clips.length + 1}：${slice[0].text.slice(0, 14)}`,
        hookText: slice[0].text.slice(0, 12),
        start: Number(s.toFixed(2)),
        end: Number(e.toFixed(2)),
        score: Math.min(98, baseScore),
        hookScore: Math.min(98, baseScore + (i === 0 ? 3 : -2)),
        densityScore: Math.min(97, baseScore - 1),
        reason: hasNumbers || hasQuestion ? '含核心数字结论或悬念反问，适合独立成条' : '语义完整段，节奏紧凑',
      });
    }
    return { clips: clips.sort((a, b) => b.score - a.score), mode: 'offline' };
  }

  const mid = Number((dur / 2).toFixed(2));
  return {
    mode: 'offline',
    clips: [
      {
        id: 'clip_1',
        title: '黄金开场完整版',
        hookText: '90%的人都踩过的坑',
        start: 0,
        end: dur,
        score: 89,
        hookScore: 91,
        densityScore: 87,
        reason: '完整保留前 3 秒钩子与核心结论',
      },
      {
        id: 'clip_2',
        title: '核心干货精华切片',
        hookText: '关键数据直接看',
        start: Math.max(0, Number((mid * 0.4).toFixed(2))),
        end: dur,
        score: 83,
        hookScore: 82,
        densityScore: 85,
        reason: '直奔主题结论段，适合二次分发',
      },
    ],
  };
}

/** 提取 1.3x 放大高亮关键词（使用 polish 工位） */
export async function extractHighlightKeywords(segments = [], aiConfig = {}) {
  if (!segments.length) return { keywords: [], mode: 'offline' };
  const cfg = resolveRoleConfig(aiConfig, 'polish');

  if (cfg.apiKey) {
    try {
      const sys = '请从以下短视频逐字稿中提取 6~15 个最适合在字幕中放大亮色高亮的核心词（如数字金额、专有名词、强情绪动词/反转词），输出 JSON：{"keywords":["词1","词2"]}。';
      const res = await callChatJson(sys, { text: segments.map((s) => s.text).join('\n') }, cfg);
      if (res && Array.isArray(res.keywords)) {
        return { keywords: res.keywords.filter(Boolean).slice(0, 20), mode: 'ai', modelUsed: cfg.model };
      }
    } catch {
      // 降级本地提取
    }
  }

  const joined = segments.map((s) => s.text).join(' ');
  const found = new Set();
  const numHits = joined.match(/\d+(?:\.\d+)?[%％万亿千百倍年月日天元块]?/g) || [];
  numHits.forEach((w) => found.add(w));

  const powerWords = ['核心', '关键', '底层逻辑', '暴跌', '爆发', '翻倍', '真相', '千万别', '必须', '避坑', '唯一', '免费', '自动化', 'AI', '效率'];
  for (const pw of powerWords) {
    if (joined.includes(pw)) found.add(pw);
  }
  return { keywords: Array.from(found).slice(0, 16), mode: 'offline' };
}

/**
 * 剪辑总导演（Director LLM）：
 * 结合逐字稿文案自动策划全片高级感分镜表（顶部标题、3s Hook、推荐紧凑倍速、3~6 个 B-roll 画中画/全屏视觉插画节点及生图 Prompt）
 */
export async function planDirectorStoryboard({
  segments = [],
  totalDuration = 15,
  visualStyle = 'black-gold',
  targetAspect = '9:16',
  aiConfig = {},
}) {
  const styleCfg = VISUAL_STYLE_CONFIGS[visualStyle] || VISUAL_STYLE_CONFIGS['black-gold'];
  const directorCfg = resolveRoleConfig(aiConfig, 'director');
  const dur = Math.max(2, Number(totalDuration) || 15);

  if (directorCfg.apiKey && segments.length > 0) {
    try {
      const sys = [
        `你是一位顶级高级感口播短视频导演（视觉风格：${styleCfg.name}，目标画幅：${targetAspect}）。`,
        '请通读口播逐字稿，完成全片高级感精剪分镜策划：',
        '1. titleText：提炼4~12字常驻顶部悬念大标题；',
        '2. hookText：提炼4~10字前3秒爆点冲击字卡；',
        '3. recommendedSpeed：口播紧凑语速建议（1.0~1.15之间，如 1.05 或 1.1）；',
        '4. highlightWords：6~12个需1.3倍放大的核心关键词；',
        '5. brollPlans：规划 2~5 个需要视觉辅助的 B-roll 节点，避免开场前1秒挡住主角，每个节点包含：',
        '   - id, start, end (秒，必须在总时长范围内且互不重叠),',
        '   - displayMode: "pip" (画中画浮窗，推荐60%以上节点用pip保持口播呼吸感) 或 "fullscreen" (全屏视觉转场插画),',
        '   - visualType: "ai_image" (场景隐喻/概念大片) 或 "info_card" (适合数字对比/结论金句卡片),',
        '   - label: 4~10字中文短标签（如果是 info_card 会直接作为卡片主标题）,',
        '   - caption: 8~16字中文分镜说明（如果是 info_card 会作为卡片副标题）,',
        '   - prompt: 英文高级感生图提示词（描述具体视觉隐喻、构图、光线，禁止出现文字）。',
        '严格返回 JSON：{"titleText":"","hookText":"","recommendedSpeed":1.08,"highlightWords":[],"brollPlans":[...]}。',
      ].join('\n');

      const res = await callChatJson(
        sys,
        { totalDuration: dur, visualStyle: styleCfg.name, segments },
        directorCfg
      );

      if (res && Array.isArray(res.brollPlans) && res.brollPlans.length > 0) {
        const sanitizedPlans = res.brollPlans
          .map((p, idx) => {
            const s = Math.max(0.5, Math.min(dur - 1.2, Number(p.start) || (idx * 4 + 1.5)));
            const e = Math.min(dur - 0.2, Math.max(s + 1.5, Number(p.end) || s + 2.8));
            return {
              id: p.id || `broll_${idx + 1}`,
              start: Number(s.toFixed(2)),
              end: Number(e.toFixed(2)),
              displayMode: p.displayMode === 'fullscreen' ? 'fullscreen' : 'pip',
              visualType: p.visualType === 'info_card' ? 'info_card' : 'ai_image',
              label: String(p.label || `核心视效 ${idx + 1}`).slice(0, 16),
              caption: String(p.caption || '').slice(0, 28),
              prompt: String(p.prompt || styleCfg.promptSuffix),
              layout: {
                xPct: idx % 2 === 0 ? 73 : 27,
                yPct: 28,
                scale: 1,
                widthPct: 38,
                heightPct: 22,
              },
            };
          })
          .slice(0, 6);

        return {
          mode: 'ai',
          modelUsed: directorCfg.model,
          titleText: String(res.titleText || ''),
          hookText: String(res.hookText || ''),
          recommendedSpeed: Math.max(1.0, Math.min(1.25, Number(res.recommendedSpeed) || 1.05)),
          highlightWords: Array.isArray(res.highlightWords) ? res.highlightWords : [],
          brollPlans: sanitizedPlans,
        };
      }
    } catch {
      // 降级本地启发式导演规划
    }
  }

  // 本地启发式分镜规划兜底
  const validSegs = segments.filter((s) => !s.isNg && String(s.text || '').trim());
  const firstText = validSegs[0]?.text || '效率提升的关键转折';
  const brollCount = dur < 8 ? 1 : dur < 18 ? 2 : 3;
  const step = dur / (brollCount + 0.6);

  const brollPlans = [];
  for (let i = 0; i < brollCount; i++) {
    const start = Number(Math.max(1.0, (i + 0.45) * step).toFixed(2));
    const end = Number(Math.min(dur - 0.3, start + Math.min(3.0, step * 0.62)).toFixed(2));
    if (end <= start + 0.6) continue;

    // 从最接近该时间段的台词提炼分镜
    const nearSeg = validSegs.find((s) => s.end >= start && s.start <= end) || validSegs[i % Math.max(1, validSegs.length)];
    const segText = nearSeg?.text || '自动化效率升级与结构重塑';
    const hasDigit = /\d+/.test(segText);

    brollPlans.push({
      id: `broll_${i + 1}`,
      start,
      end,
      displayMode: 'pip',
      visualType: hasDigit || i % 2 === 1 ? 'info_card' : 'ai_image',
      label: segText.slice(0, 10),
      caption: segText.slice(0, 22),
      prompt: `editorial conceptual visual metaphor for "${segText.slice(0, 30)}", ${styleCfg.promptSuffix}`,
      layout: {
        xPct: i % 2 === 0 ? 73 : 27,
        yPct: 27,
        scale: 1,
        widthPct: 38,
        heightPct: 22,
      },
    });
  }

  const kwRes = await extractHighlightKeywords(validSegs, aiConfig);

  return {
    mode: 'offline',
    titleText: firstText.slice(0, 12),
    hookText: validSegs[1]?.text?.slice(0, 10) || firstText.slice(0, 10),
    recommendedSpeed: 1.05,
    highlightWords: kwRes.keywords,
    brollPlans,
  };
}
