/**
 * ASS 高定动态字幕与程序化 HUD 包装生成器
 * 复刻 VideoLingo 单行断句 + 关键词 1.3x 放大 + HyperFrames 程序化 HUD（坐标与缩放 100% 同步画布拖拽结果）
 */

export const SUBTITLE_PRESETS = {
  'black-gold': {
    id: 'black-gold',
    name: '黑金财经',
    primaryHex: '#FFFFFF',
    highlightHex: '#FFD524',
    outlineHex: '#111111',
    backHex: '#000000',
    fontSize: 54,
    outline: 4,
    shadow: 2,
    borderStyle: 1,
  },
  'warm-pop': {
    id: 'warm-pop',
    name: '暖黄波普',
    primaryHex: '#FFE135',
    highlightHex: '#FF4D4F',
    outlineHex: '#18181B',
    backHex: '#000000',
    fontSize: 58,
    outline: 5,
    shadow: 3,
    borderStyle: 1,
  },
  'neon-cyan': {
    id: 'neon-cyan',
    name: '荧光爆点',
    primaryHex: '#F4F4F5',
    highlightHex: '#22D3EE',
    outlineHex: '#09090B',
    backHex: '#09090B',
    fontSize: 54,
    outline: 4,
    shadow: 2,
    borderStyle: 1,
  },
  'minimal-white': {
    id: 'minimal-white',
    name: '极简白字',
    primaryHex: '#FFFFFF',
    highlightHex: '#FBBF24',
    outlineHex: '#27272A',
    backHex: '#000000',
    fontSize: 50,
    outline: 3,
    shadow: 2,
    borderStyle: 1,
  },
  'alert-red': {
    id: 'alert-red',
    name: '红黑警示',
    primaryHex: '#FFFFFF',
    highlightHex: '#FF3B30',
    outlineHex: '#18181B',
    backHex: '#991B1B',
    fontSize: 56,
    outline: 4,
    shadow: 2,
    borderStyle: 1,
  },
  'bilingual-pro': {
    id: 'bilingual-pro',
    name: '黑底条卡',
    primaryHex: '#FFFFFF',
    highlightHex: '#FACC15',
    outlineHex: '#000000',
    backHex: '#18181B',
    fontSize: 52,
    outline: 2,
    shadow: 0,
    borderStyle: 3, // Opaque box
  },
};

/** #RRGGBB -> &HAABBGGRR */
export function hexToAssColor(hex, alphaHex = '00') {
  const clean = (hex || '#FFFFFF').replace('#', '').trim();
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, 'F').slice(0, 6);
  const r = full.slice(0, 2).toUpperCase();
  const g = full.slice(2, 4).toUpperCase();
  const b = full.slice(4, 6).toUpperCase();
  return `&H${alphaHex.toUpperCase()}${b}${g}${r}`;
}

/** 秒数 -> ASS 时间戳 h:mm:ss.cc */
export function formatAssTime(sec) {
  const safe = Math.max(0, Number(sec) || 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.min(99, Math.round((safe - Math.floor(safe)) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/** 秒数 -> SRT 时间戳 hh:mm:ss,mmm */
export function formatSrtTime(sec) {
  const safe = Math.max(0, Number(sec) || 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.min(999, Math.round((safe - Math.floor(safe)) * 1000));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function escapeAssText(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/\r?\n/g, '\\N');
}

/**
 * VideoLingo 语义断句：将较长台词按 5~12 字单行拆分并按字数比例分配起止时间
 */
export function splitSubtitlesToShortLines(segments, maxChars = 12) {
  const result = [];
  for (const seg of segments) {
    const raw = String(seg.text || '').trim();
    if (!raw) continue;
    const start = Number(seg.start || 0);
    const end = Number(seg.end || start + 2);
    if (end <= start) continue;

    // 若本身不超过限制，直接保留
    if (raw.length <= maxChars) {
      result.push({ ...seg, text: raw, start, end });
      continue;
    }

    // 优先按标点拆分
    const pieces = raw
      .split(/(?<=[，。！？；：、,.!?;])\s*/g)
      .map((s) => s.trim())
      .filter(Boolean);

    const chunks = [];
    for (const p of pieces) {
      if (p.length <= maxChars) {
        chunks.push(p);
      } else {
        for (let i = 0; i < p.length; i += maxChars) {
          chunks.push(p.slice(i, i + maxChars));
        }
      }
    }

    // 合并过短碎块（<=2字）
    const merged = [];
    for (const c of chunks) {
      if (merged.length > 0 && (c.length <= 2 || merged[merged.length - 1].length + c.length <= maxChars)) {
        merged[merged.length - 1] += c;
      } else {
        merged.push(c);
      }
    }

    const totalLen = merged.reduce((acc, s) => acc + s.length, 0) || 1;
    let cursor = start;
    const dur = end - start;
    merged.forEach((line, idx) => {
      const share = (line.length / totalLen) * dur;
      const lineEnd = idx === merged.length - 1 ? end : Number((cursor + share).toFixed(3));
      result.push({
        ...seg,
        id: `${seg.id || 'sub'}_${idx}`,
        text: line.replace(/[，。；：、,.]$/, ''),
        start: Number(cursor.toFixed(3)),
        end: lineEnd,
      });
      cursor = lineEnd;
    });
  }
  return result;
}

/**
 * 为关键词与核心数字添加 ASS 1.3x 放大高亮标签
 */
function highlightKeywordsInAss(text, highlightWords = [], highlightAssColor = '&H0024D5FF&', baseScalePct = 100) {
  const safeText = escapeAssText(text);
  const autoWords = [];

  // 自动识别金额/百分比/年份/倍数等数字爆点词
  const numMatches = safeText.match(/\d+(?:\.\d+)?[%％万亿千百倍年月日天秒元块]+/g);
  if (numMatches) {
    autoWords.push(...numMatches);
  }

  const allTargets = Array.from(
    new Set(
      [...(Array.isArray(highlightWords) ? highlightWords : []), ...autoWords]
        .map((w) => String(w || '').trim())
        .filter((w) => w.length >= 1)
    )
  ).sort((a, b) => b.length - a.length);

  if (!allTargets.length) return safeText;

  const boostScale = Math.round(baseScalePct * 1.28);
  const escapedTargets = allTargets.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escapedTargets.join('|')})`, 'g');

  return safeText.replace(regex, (match) => {
    return `{\\fscx${boostScale}\\fscy${boostScale}\\c${highlightAssColor}\\b1}${match}{\\fscx${baseScalePct}\\fscy${baseScalePct}\\rSubBase}`;
  });
}

/** 构建圆角矩形 ASS 矢量路径 (\p1)，以 (0,0) 为左上角 */
function buildRoundedRectPath(w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  const k = Math.round(radius * 0.55);
  return [
    `m ${radius} 0`,
    `l ${w - radius} 0`,
    `b ${w - radius + k} 0 ${w} ${radius - k} ${w} ${radius}`,
    `l ${w} ${h - radius}`,
    `b ${w} ${h - radius + k} ${w - radius + k} ${h} ${w - radius} ${h}`,
    `l ${radius} ${h}`,
    `b ${radius - k} ${h} 0 ${h - radius + k} 0 ${h - radius}`,
    `l 0 ${radius}`,
    `b 0 ${radius - k} ${radius - k} 0 ${radius} 0`,
  ].join(' ');
}

function buildRectPath(w, h) {
  return `m 0 0 l ${w} 0 l ${w} ${h} l 0 ${h}`;
}

/**
 * 生成完整 ASS 字幕 + 程序化 HUD 文件内容（UTF-8 BOM 友好）
 */
export function generateOverlayAss({
  width = 1080,
  height = 1920,
  totalDuration = 10,
  subtitles = [],
  subtitlePresetId = 'black-gold',
  highlightWords = [],
  enableKeywordBoost = true,
  enableLineSplit = true,
  // 包装 HUD 参数（全部支持工作区拖拽坐标与缩放）
  showTitle = false,
  titleText = '',
  showHook = false,
  hookText = '',
  hookDurationSec = 3,
  showIpBadge = false,
  ipBadgeText = '',
  showProgressBar = false,
  progressStyle = 'minimal', // minimal | chapters
  chapterCount = 4,
  overlayLayout = {},
}) {
  const preset = SUBTITLE_PRESETS[subtitlePresetId] || SUBTITLE_PRESETS['black-gold'];
  const scaleFactor = Math.min(width, height) / 1080;

  const subLayout = overlayLayout.subtitle || { xPct: 50, yPct: 75, scale: 1 };
  const titleLayout = overlayLayout.title || { xPct: 50, yPct: 12, scale: 1 };
  const hookLayout = overlayLayout.hook || { xPct: 50, yPct: 45, scale: 1 };
  const ipLayout = overlayLayout.ipBadge || { xPct: 50, yPct: 86, scale: 1 };
  const barLayout = overlayLayout.progressBar || { xPct: 50, yPct: 93, widthPct: 84, heightPct: 1.2 };

  const baseSubFont = Math.round(preset.fontSize * scaleFactor);
  const subScalePct = Math.round((subLayout.scale || 1) * 100);
  const primaryAss = hexToAssColor(preset.primaryHex);
  const highlightAss = hexToAssColor(preset.highlightHex);
  const outlineAss = hexToAssColor(preset.outlineHex);
  const backAss = hexToAssColor(preset.backHex, preset.borderStyle === 3 ? '30' : '80');

  const titleFontSize = Math.round(62 * scaleFactor);
  const hookFontSize = Math.round(74 * scaleFactor);
  const ipFontSize = Math.round(34 * scaleFactor);

  const lines = [
    '[Script Info]',
    'Title: 鹤诗的短视频剪辑工作台输出包装',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: SubBase,Microsoft YaHei,${baseSubFont},${primaryAss},${highlightAss},${outlineAss},${backAss},-1,0,0,0,100,100,1,0,${preset.borderStyle},${preset.outline},${preset.shadow},5,30,30,20,1`,
    `Style: TitleHUD,Microsoft YaHei,${titleFontSize},&H00FFFFFF&,&H0000D5FF&,&H00121215&,&H90000000&,-1,0,0,0,100,100,2,0,1,5,3,5,30,30,20,1`,
    `Style: HookHUD,Microsoft YaHei,${hookFontSize},&H0024D5FF&,&H00FFFFFF&,&H000A0A0D&,&H99000000&,-1,0,0,0,100,100,2,0,1,6,4,5,30,30,20,1`,
    `Style: IpBadgeText,Microsoft YaHei,${ipFontSize},&H00121215&,&H00FFFFFF&,&H00FFFFFF&,&H00000000&,-1,0,0,0,100,100,1,0,1,0,0,5,10,10,10,1`,
    `Style: ShapeLayer,Arial,20,&H00FFFFFF&,&H00FFFFFF&,&H00000000&,&H00000000&,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const totalTimeStr = formatAssTime(totalDuration);

  // 1. 顶部主题大标题（常驻，支持画布拖拽位置与缩放）
  if (showTitle && titleText.trim()) {
    const tx = Math.round((titleLayout.xPct / 100) * width);
    const ty = Math.round((titleLayout.yPct / 100) * height);
    const tScale = Math.round((titleLayout.scale || 1) * 100);
    const cleanTitle = escapeAssText(titleText.trim());
    lines.push(
      `Dialogue: 5,0:00:00.00,${totalTimeStr},TitleHUD,,0,0,0,,{\\an5\\pos(${tx},${ty})\\fscx${tScale}\\fscy${tScale}\\fad(180,180)}${cleanTitle}`
    );
  }

  // 2. 开场 3s Hook 冲击字卡（支持拖拽位置与缩放）
  if (showHook && hookText.trim()) {
    const hx = Math.round((hookLayout.xPct / 100) * width);
    const hy = Math.round((hookLayout.yPct / 100) * height);
    const hScale = Math.round((hookLayout.scale || 1) * 100);
    const hZoomStart = Math.round(hScale * 1.15);
    const hookEnd = formatAssTime(Math.min(totalDuration, Math.max(0.8, hookDurationSec)));
    const cleanHook = escapeAssText(hookText.trim());
    lines.push(
      `Dialogue: 6,0:00:00.00,${hookEnd},HookHUD,,0,0,0,,{\\an5\\pos(${hx},${hy})\\fscx${hZoomStart}\\fscy${hZoomStart}\\t(0,220,\\fscx${hScale}\\fscy${hScale})\\fad(100,260)}${cleanHook}`
    );
  }

  // 3. 可选 IP 胶囊标（不预设文字，仅当用户开启且填写内容时渲染）
  if (showIpBadge && ipBadgeText.trim()) {
    const cleanIp = ipBadgeText.trim();
    const ipScale = ipLayout.scale || 1;
    const cx = Math.round((ipLayout.xPct / 100) * width);
    const cy = Math.round((ipLayout.yPct / 100) * height);
    const charW = Math.round(ipFontSize * 0.95 * ipScale);
    const boxW = Math.max(120, Math.round((cleanIp.length * charW + 56 * scaleFactor * ipScale)));
    const boxH = Math.round(58 * scaleFactor * ipScale);
    const bx = Math.round(cx - boxW / 2);
    const by = Math.round(cy - boxH / 2);
    const pillPath = buildRoundedRectPath(boxW, boxH, Math.round(boxH / 2));
    const tScale = Math.round(ipScale * 100);

    // 胶囊琥珀金背景
    lines.push(
      `Dialogue: 4,0:00:00.00,${totalTimeStr},ShapeLayer,,0,0,0,,{\\an7\\pos(${bx},${by})\\c&H0024B8FF&\\1a&H0A&\\p1}${pillPath}{\\p0}`
    );
    // 胶囊文字
    lines.push(
      `Dialogue: 5,0:00:00.00,${totalTimeStr},IpBadgeText,,0,0,0,,{\\an5\\pos(${cx},${cy})\\fscx${tScale}\\fscy${tScale}}${escapeAssText(cleanIp)}`
    );
  }

  // 4. 底部动态进度条（支持工作区位置与宽高调节）
  if (showProgressBar && totalDuration > 0.2) {
    const barW = Math.max(120, Math.round(((barLayout.widthPct || 84) / 100) * width));
    const barH = Math.max(8, Math.round(((barLayout.heightPct || 1.2) / 100) * height));
    const cx = Math.round(((barLayout.xPct || 50) / 100) * width);
    const cy = Math.round(((barLayout.yPct || 93) / 100) * height);
    const x1 = Math.round(cx - barW / 2);
    const y1 = Math.round(cy - barH / 2);
    const x2 = x1 + barW;
    const y2 = y1 + barH;
    const totalMs = Math.max(200, Math.round(totalDuration * 1000));
    const trackPath = buildRoundedRectPath(barW, barH, Math.round(barH / 2));

    // 底槽（半透明暗色）
    lines.push(
      `Dialogue: 3,0:00:00.00,${totalTimeStr},ShapeLayer,,0,0,0,,{\\an7\\pos(${x1},${y1})\\c&H003F3F46&\\1a&H55&\\p1}${trackPath}{\\p0}`
    );
    // 随播放时间向右平滑推进的亮琥珀金进度条
    lines.push(
      `Dialogue: 4,0:00:00.00,${totalTimeStr},ShapeLayer,,0,0,0,,{\\an7\\pos(${x1},${y1})\\c&H0024B8FF&\\1a&H00&\\clip(${x1},${y1},${x1 + 2},${y2})\\t(0,${totalMs},\\clip(${x1},${y1},${x2},${y2}))\\p1}${trackPath}{\\p0}`
    );

    // 章节分段刻度
    if (progressStyle === 'chapters' && chapterCount > 1) {
      const divW = Math.max(3, Math.round(4 * scaleFactor));
      const divPath = buildRectPath(divW, barH);
      for (let i = 1; i < chapterCount; i++) {
        const dx = Math.round(x1 + (barW * i) / chapterCount);
        lines.push(
          `Dialogue: 5,0:00:00.00,${totalTimeStr},ShapeLayer,,0,0,0,,{\\an7\\pos(${dx},${y1})\\c&H0009090B&\\1a&H00&\\p1}${divPath}{\\p0}`
        );
      }
    }
  }

  // 5. VideoLingo 动态语义字幕（支持关键词 1.3x 放大高亮 + 拖拽定位）
  const processedSubs = enableLineSplit
    ? splitSubtitlesToShortLines(subtitles, 12)
    : subtitles;

  const sx = Math.round((subLayout.xPct / 100) * width);
  const sy = Math.round((subLayout.yPct / 100) * height);

  for (const sub of processedSubs) {
    const startSec = Math.max(0, Number(sub.start || 0));
    const endSec = Math.max(startSec + 0.12, Number(sub.end || startSec + 1.5));
    if (startSec >= totalDuration) continue;
    const clampedEnd = Math.min(totalDuration, endSec);

    const lineKeywords = [
      ...(Array.isArray(highlightWords) ? highlightWords : []),
      ...(Array.isArray(sub.keywords) ? sub.keywords : []),
    ];

    const formattedText = enableKeywordBoost
      ? highlightKeywordsInAss(sub.text, lineKeywords, highlightAss, subScalePct)
      : escapeAssText(sub.text);

    // 轻弹入动效：从 92% -> 100%
    const popStart = Math.round(subScalePct * 0.92);
    lines.push(
      `Dialogue: 6,${formatAssTime(startSec)},${formatAssTime(clampedEnd)},SubBase,,0,0,0,,{\\an5\\pos(${sx},${sy})\\fscx${popStart}\\fscy${popStart}\\t(0,85,\\fscx${subScalePct}\\fscy${subScalePct})}${formattedText}`
    );
  }

  return '\uFEFF' + lines.join('\r\n');
}

/** 生成标准 SRT 字幕文件 */
export function generateSrtContent(subtitles = []) {
  const valid = subtitles.filter((s) => String(s.text || '').trim().length > 0);
  return valid
    .map((s, idx) => {
      const start = formatSrtTime(s.start || 0);
      const end = formatSrtTime(s.end || (s.start || 0) + 1.5);
      return `${idx + 1}\r\n${start} --> ${end}\r\n${String(s.text).trim()}`;
    })
    .join('\r\n\r\n');
}

/** 简单解析上传的 SRT 文本为字幕数组 */
export function parseSrtContent(rawText = '') {
  const blocks = String(rawText)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/\n{2,}/);

  const items = [];
  const parseTs = (ts) => {
    const m = ts.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) return 0;
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
  };

  blocks.forEach((blk, idx) => {
    const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return;
    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx === -1) return;
    const [startStr, endStr] = lines[timeLineIdx].split('-->');
    const text = lines.slice(timeLineIdx + 1).join(' ').trim();
    if (!text) return;
    items.push({
      id: `srt_${idx + 1}`,
      start: Number(parseTs(startStr).toFixed(3)),
      end: Number(parseTs(endStr).toFixed(3)),
      text,
      isNg: false,
      keywords: [],
    });
  });
  return items;
}
