import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { hexToAssColor } from './assGenerator.mjs';
import { TEMP_ROOT } from './ffmpegPipeline.mjs';

const BROLL_ROOT = path.join(TEMP_ROOT, 'broll');

export const VISUAL_STYLE_CONFIGS = {
  'black-gold': {
    id: 'black-gold',
    name: '黑金商业大片',
    promptSuffix: 'cinematic dark obsidian background, brushed champagne gold rim lighting, ultra clean luxury editorial photography, minimalist composition, 8k, no text',
    bgHex: '#0D0E12',
    cardHex: '#181920',
    accentHex: '#FBBF24',
    textHex: '#FFFFFF',
    subHex: '#D4D4D8',
  },
  'cyber-hud': {
    id: 'cyber-hud',
    name: '赛博科技 HUD',
    promptSuffix: 'futuristic deep navy dark studio, glowing cyan and electric blue holographic accents, clean minimal tech photography, crisp focus, 8k, no text',
    bgHex: '#070B14',
    cardHex: '#0F172A',
    accentHex: '#22D3EE',
    textHex: '#F8FAFC',
    subHex: '#94A3B8',
  },
  'editorial-minimal': {
    id: 'editorial-minimal',
    name: '极简杂志编辑风',
    promptSuffix: 'modern architectural studio aesthetic, muted warm stone and charcoal tones, soft diffused museum lighting, clean editorial composition, 8k, no text',
    bgHex: '#161618',
    cardHex: '#222226',
    accentHex: '#F59E0B',
    textHex: '#FAFAFA',
    subHex: '#A1A1AA',
  },
  'documentary-film': {
    id: 'documentary-film',
    name: '纪实电影质感',
    promptSuffix: '35mm anamorphic film grain, moody teal and warm amber color grading, authentic storytelling visual metaphor, shallow depth of field, no text',
    bgHex: '#121417',
    cardHex: '#1E2229',
    accentHex: '#FB923C',
    textHex: '#F4F4F5',
    subHex: '#CBD5E1',
  },
};

function normalizeBaseUrl(baseUrl) {
  const clean = (baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  return clean.endsWith('/v1') || clean.includes('/v1beta') ? clean : `${clean}/v1`;
}

function escapeAss(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/\r?\n/g, '\\N');
}

function wrapLines(text, maxChars = 14) {
  const clean = String(text || '').trim();
  if (!clean) return '';
  if (clean.length <= maxChars) return clean;
  const parts = [];
  for (let i = 0; i < clean.length; i += maxChars) {
    parts.push(clean.slice(i, i + maxChars));
  }
  return parts.slice(0, 3).join('\\N');
}

/**
 * 本地零依赖高定信息视觉卡片生成器（FFmpeg + libass）
 * 用于：1) 导演规划为数据/结论信息卡；2) 未填生图 Key 或远端生图失败时的无缝优雅兜底
 */
export async function renderLocalInfoCard({
  label = '核心结论',
  caption = '关键洞察与结构拆解',
  visualStyle = 'black-gold',
  displayMode = 'pip',
  targetAspect = '9:16',
}) {
  await fs.mkdir(BROLL_ROOT, { recursive: true });
  const style = VISUAL_STYLE_CONFIGS[visualStyle] || VISUAL_STYLE_CONFIGS['black-gold'];

  let width = 960;
  let height = 600;
  if (displayMode === 'fullscreen') {
    if (targetAspect === '16:9') {
      width = 1920;
      height = 1080;
    } else if (targetAspect === '3:4') {
      width = 1080;
      height = 1440;
    } else {
      width = 1080;
      height = 1920;
    }
  }

  const jobDir = path.join(BROLL_ROOT, `card_${crypto.randomBytes(4).toString('hex')}`);
  await fs.mkdir(jobDir, { recursive: true });
  const outPng = path.join(BROLL_ROOT, `broll_card_${Date.now()}_${crypto.randomBytes(2).toString('hex')}.png`);

  const cardW = Math.round(width * 0.86);
  const cardH = Math.round(height * 0.72);
  const cardX = Math.round((width - cardW) / 2);
  const cardY = Math.round((height - cardH) / 2);
  const barH = Math.max(8, Math.round(cardH * 0.025));

  const assBg = hexToAssColor(style.cardHex, '10');
  const assAccent = hexToAssColor(style.accentHex, '00');
  const assText = hexToAssColor(style.textHex, '00');
  const assSub = hexToAssColor(style.subHex, '00');
  const assBorder = hexToAssColor(style.accentHex, '77');

  const tagFont = Math.max(22, Math.round(Math.min(width, height) * 0.042));
  const titleFont = Math.max(36, Math.round(Math.min(width, height) * 0.075));
  const subFont = Math.max(24, Math.round(Math.min(width, height) * 0.045));

  const assContent = '\uFEFF' + [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Shape,Arial,20,&H00FFFFFF&,&H00FFFFFF&,&H00000000&,&H00000000&,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1`,
    `Style: Tag,Microsoft YaHei,${tagFont},${assAccent},&H00FFFFFF&,&H00000000&,&H00000000&,-1,0,0,0,100,100,2,0,1,0,0,4,0,0,0,1`,
    `Style: MainTitle,Microsoft YaHei,${titleFont},${assText},&H00FFFFFF&,&H00000000&,&H00000000&,-1,0,0,0,100,100,1,0,1,0,0,5,0,0,0,1`,
    `Style: SubText,Microsoft YaHei,${subFont},${assSub},&H00FFFFFF&,&H00000000&,&H00000000&,0,0,0,0,100,100,1,0,1,0,0,5,0,0,0,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    // 卡片边框与底框
    `Dialogue: 1,0:00:00.00,0:00:01.00,Shape,,0,0,0,,{\\an7\\pos(${cardX - 2},${cardY - 2})\\c${assBorder}\\p1}m 0 0 l ${cardW + 4} 0 l ${cardW + 4} ${cardH + 4} l 0 ${cardH + 4}{\\p0}`,
    `Dialogue: 2,0:00:00.00,0:00:01.00,Shape,,0,0,0,,{\\an7\\pos(${cardX},${cardY})\\c${assBg}\\p1}m 0 0 l ${cardW} 0 l ${cardW} ${cardH} l 0 ${cardH}{\\p0}`,
    // 顶部强调流光条
    `Dialogue: 3,0:00:00.00,0:00:01.00,Shape,,0,0,0,,{\\an7\\pos(${cardX},${cardY})\\c${assAccent}\\p1}m 0 0 l ${cardW} 0 l ${cardW} ${barH} l 0 ${barH}{\\p0}`,
    // 角标标签
    `Dialogue: 4,0:00:00.00,0:00:01.00,Tag,,0,0,0,,{\\an4\\pos(${cardX + Math.round(cardW * 0.07)},${cardY + Math.round(cardH * 0.18)})}◆ ${escapeAss(style.name)} · KEY POINT`,
    // 主标题
    `Dialogue: 5,0:00:00.00,0:00:01.00,MainTitle,,0,0,0,,{\\an5\\pos(${Math.round(width / 2)},${Math.round(cardY + cardH * 0.48)})}${escapeAss(wrapLines(label, 12))}`,
    // 副标题说明
    `Dialogue: 5,0:00:00.00,0:00:01.00,SubText,,0,0,0,,{\\an5\\pos(${Math.round(width / 2)},${Math.round(cardY + cardH * 0.78)})}${escapeAss(wrapLines(caption, 18))}`,
  ].join('\r\n');

  try {
    await fs.writeFile(path.join(jobDir, 'card.ass'), assContent, 'utf8');
    await new Promise((resolve, reject) => {
      const proc = spawn(
        'ffmpeg',
        [
          '-y',
          '-hide_banner',
          '-loglevel', 'error',
          '-f', 'lavfi',
          '-i', `color=c=${style.bgHex}:s=${width}x${height}:d=0.1`,
          '-vf', `ass='card.ass'`,
          '-frames:v', '1',
          outPng,
        ],
        { cwd: jobDir, windowsHide: true }
      );
      let err = '';
      proc.stderr.on('data', (d) => { err += d.toString(); });
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(err.slice(-300) || `ffmpeg card exit ${code}`));
      });
    });

    return {
      path: outPng,
      fileName: path.basename(outPng),
      source: 'info_card',
    };
  } finally {
    await fs.rm(jobDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * 调用 API 生图模型（OpenAI / 火山方舟即梦 / 硅基流动 FLUX / Gemini）生成 B-roll，失败时无缝兜底信息卡
 */
export async function generateBrollAsset({
  plan,
  visualStyle = 'black-gold',
  targetAspect = '9:16',
  imageConfig = {},
}) {
  await fs.mkdir(BROLL_ROOT, { recursive: true });
  const styleCfg = VISUAL_STYLE_CONFIGS[visualStyle] || VISUAL_STYLE_CONFIGS['black-gold'];
  const apiKey = (imageConfig.apiKey || '').trim();

  if (plan.visualType === 'info_card' || !apiKey) {
    const card = await renderLocalInfoCard({
      label: plan.label || '核心结论',
      caption: plan.caption || '',
      visualStyle,
      displayMode: plan.displayMode || 'pip',
      targetAspect,
    });
    return {
      ...card,
      fallbackReason: !apiKey && plan.visualType !== 'info_card' ? '未配置生图 API Key，已自动生成高定信息卡片' : undefined,
    };
  }

  const finalPrompt = `${plan.prompt || plan.caption || plan.label}, ${styleCfg.promptSuffix}`;
  const baseUrl = normalizeBaseUrl(imageConfig.baseUrl);
  const model = imageConfig.model || 'gpt-image-1';
  const outPng = path.join(BROLL_ROOT, `broll_ai_${Date.now()}_${crypto.randomBytes(2).toString('hex')}.png`);

  try {
    // 1) Gemini 原生图像生成协议
    if (imageConfig.provider === 'gemini' || baseUrl.includes('generativelanguage.googleapis.com')) {
      const geminiModel = model.startsWith('models/') ? model : `models/${model}`;
      const endpoint = `${baseUrl.replace(/\/v1$/, '')}/v1beta/${geminiModel}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: finalPrompt }] }],
          generationConfig: { responseModalities: ['IMAGE'] },
        }),
      });
      if (!res.ok) throw new Error(`Gemini 生图报错 (${res.status})`);
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const imgPart = parts.find((p) => p.inlineData?.data);
      if (!imgPart) throw new Error('Gemini 未返回图像数据');
      await fs.writeFile(outPng, Buffer.from(imgPart.inlineData.data, 'base64'));
      return { path: outPng, fileName: path.basename(outPng), source: 'ai_image' };
    }

    // 2) OpenAI / 火山方舟即梦 / 硅基流动 FLUX / 聚合网关标准 /images/generations 协议
    const size = plan.displayMode === 'fullscreen'
      ? (targetAspect === '16:9' ? '1536x1024' : '1024x1536')
      : '1024x1024';

    const bodyPayload = {
      model,
      prompt: finalPrompt,
      n: 1,
      size,
      response_format: 'b64_json',
    };

    let res = await fetch(`${baseUrl}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(bodyPayload),
    });

    // 部分即梦/Flux网关不支持 response_format 字段，失败时去掉 response_format 重试一次
    if (!res.ok && res.status === 400) {
      delete bodyPayload.response_format;
      res = await fetch(`${baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(bodyPayload),
      });
    }

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`生图接口报错 (${res.status}): ${txt.slice(0, 180)}`);
    }

    const data = await res.json();
    const first = data?.data?.[0];
    if (first?.b64_json) {
      await fs.writeFile(outPng, Buffer.from(first.b64_json, 'base64'));
      return { path: outPng, fileName: path.basename(outPng), source: 'ai_image' };
    }
    if (first?.url) {
      const imgRes = await fetch(first.url);
      if (!imgRes.ok) throw new Error('下载生图 URL 失败');
      const buf = Buffer.from(await imgRes.arrayBuffer());
      await fs.writeFile(outPng, buf);
      return { path: outPng, fileName: path.basename(outPng), source: 'ai_image' };
    }

    throw new Error('生图返回缺少图片数据');
  } catch (err) {
    const fallback = await renderLocalInfoCard({
      label: plan.label || '核心结论',
      caption: plan.caption || '',
      visualStyle,
      displayMode: plan.displayMode || 'pip',
      targetAspect,
    });
    return {
      ...fallback,
      fallbackReason: `${err?.message || '生图失败'}，已自动兜底为高定信息卡片`,
    };
  }
}
