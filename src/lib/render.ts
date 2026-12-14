import { activeLineIndex, type LyricLine } from './lrc.ts';

export type Side = 'left' | 'right';

export const FONTS = {
  gothic: { label: '고딕', family: '"Noto Sans KR Variable", "Noto Sans JP Variable", sans-serif' },
  serif: { label: '명조', family: '"Noto Serif KR Variable", "Noto Sans JP Variable", serif' },
} as const;
export type FontKey = keyof typeof FONTS;

export type SceneInput = {
  lines: LyricLine[];
  duration: number;
  title: string;
  artist: string;
  side: Side;
  font: FontKey;
  cover: ImageBitmap | null;
};

type Tier = 'original' | 'reading' | 'translation';
type Row = { text: string; tier: Tier; y: number };
type Block = { rows: Row[]; center: number };
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type Scene = SceneInput & {
  width: number;
  height: number;
  unit: number;
  background: OffscreenCanvas;
  blocks: Block[];
  /** 발음이나 번역이 하나라도 있으면 원문을 조금 줄여 세 줄이 한 덩어리로 보이게 한다. */
  tiers: typeof PLAIN_TIERS;
  titleRows: string[];
  artistRows: string[];
};

// 1920x1080 기준 치수. 다른 해상도는 unit을 곱해 맞춘다.
const COVER = 620;
const MARGIN = 130;
const GUTTER = 110;
const LYRIC_WIDTH = 1920 - MARGIN * 2 - COVER - GUTTER;
const PLAIN_TIERS = {
  original: { size: 56, row: 76, weight: 700, alpha: 1 },
  reading: { size: 27, row: 40, weight: 500, alpha: 0.74 },
  translation: { size: 34, row: 48, weight: 500, alpha: 0.9 },
};
const STACKED_TIERS: typeof PLAIN_TIERS = { ...PLAIN_TIERS, original: { ...PLAIN_TIERS.original, size: 48, row: 64 } };
const LYRIC_GAP = 44;
const ANCHOR = 0.47;
const SWITCH_SECONDS = 0.45;
/** 줄이 불리는 순간 이미 밝아져 있도록, 전환을 조금 먼저 시작한다. */
export const LEAD_SECONDS = 0.3;

const tierFont = (scene: { font: FontKey; unit: number; tiers: typeof PLAIN_TIERS }, tier: Tier) =>
  scene.tiers[tier].weight + ' ' + scene.tiers[tier].size * scene.unit + 'px ' + FONTS[scene.font].family;
const titleFont = (scene: { font: FontKey; unit: number }) => '700 ' + 42 * scene.unit + 'px ' + FONTS[scene.font].family;
const artistFont = (scene: { font: FontKey; unit: number }) => '500 ' + 28 * scene.unit + 'px ' + FONTS[scene.font].family;

const wordSegmenter = new Intl.Segmenter(undefined, { granularity: 'word' });

function fillRows(context: Context, text: string, width: number): string[] {
  const rows: string[] = [];
  let row = '';
  const push = (token: string) => {
    if (row && context.measureText((row + token).trimEnd()).width > width) {
      rows.push(row.trimEnd());
      row = token.trimStart();
    } else row += token;
  };
  for (const word of text.split(/(?<=\s)/)) {
    if (context.measureText(word.trimEnd()).width <= width) push(word);
    // 띄어쓰기 없는 긴 문장(일본어 등)은 단어 단위로, 그래도 길면 글자 단위로 끊는다.
    else
      for (const { segment } of wordSegmenter.segment(word)) {
        if (context.measureText(segment).width <= width) push(segment);
        else for (const letter of segment) push(letter);
      }
  }
  if (row.trim()) rows.push(row.trimEnd());
  return rows;
}

/** 줄 수를 유지하면서 줄 길이를 고르게 맞춘다. 마지막 줄에 한 단어만 남는 것을 막는다. */
function wrap(context: Context, text: string, width: number): string[] {
  return text.split('\n').flatMap((part) => {
    const rows = fillRows(context, part, width);
    if (rows.length < 2) return rows;
    let low = width / rows.length;
    let high = width;
    for (let step = 0; step < 7; step++) {
      const middle = (low + high) / 2;
      if (fillRows(context, part, middle).length > rows.length) low = middle;
      else high = middle;
    }
    return fillRows(context, part, high);
  });
}

function clampRows(rows: string[], limit: number): string[] {
  return rows.length <= limit ? rows : [...rows.slice(0, limit - 1), rows[limit - 1].slice(0, -1).trimEnd() + '…'];
}

/** 표지를 작게 줄여 흐리게 만든다. 밝은 표지는 흰 글자가 읽히도록 더 어둡게 낮춘다. */
function blurCover(cover: ImageBitmap): OffscreenCanvas {
  const size = 64;
  const radius = 8;
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(cover, 0, 0, size, size);
  const image = context.getImageData(0, 0, size, size);
  let pixels = Float32Array.from(image.data);

  // 상자 흐림을 가로·세로 세 번씩 겹치면 가우시안 흐림에 가깝다.
  for (const stride of [1, size, 1, size, 1, size]) {
    const next = new Float32Array(pixels.length);
    for (let index = 0; index < size * size; index++) {
      const position = stride === 1 ? index % size : Math.floor(index / size);
      for (let channel = 0; channel < 4; channel++) {
        let sum = 0;
        for (let shift = -radius; shift <= radius; shift++) {
          const clamped = Math.min(size - 1, Math.max(0, position + shift)) - position;
          sum += pixels[(index + clamped * stride) * 4 + channel];
        }
        next[index * 4 + channel] = sum / (radius * 2 + 1);
      }
    }
    pixels = next;
  }

  for (let i = 0; i < pixels.length; i += 4) {
    const luma = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
    const dim = 78 / Math.max(luma, 130);
    for (let channel = 0; channel < 3; channel++) {
      const vivid = luma + (pixels[i + channel] - luma) * 1.35;
      image.data[i + channel] = 8 + vivid * dim;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function paintBackground(cover: ImageBitmap | null, width: number, height: number): OffscreenCanvas {
  const full = new OffscreenCanvas(Math.round(width * 1.12), Math.round(height * 1.12));
  const context = full.getContext('2d')!;
  if (cover) {
    context.imageSmoothingQuality = 'high';
    const side = Math.max(full.width, full.height);
    context.drawImage(blurCover(cover), (full.width - side) / 2, (full.height - side) / 2, side, side);
  } else {
    context.fillStyle = '#1d1916';
    context.fillRect(0, 0, full.width, full.height);
  }
  return full;
}

export async function buildScene(input: SceneInput, width: number, height: number): Promise<Scene> {
  const unit = height / 1080;
  const tiers = input.lines.some((line) => line.reading || line.translation) ? STACKED_TIERS : PLAIN_TIERS;
  const base = { font: input.font, unit, tiers };
  const textOf = (line: LyricLine, tier: Tier) => (tier === 'original' ? line.text : (line[tier] ?? ''));
  const order: Tier[] = ['original', 'reading', 'translation'];
  // 한글 글꼴은 글자별로 나뉘어 있어, 실제로 쓰는 글자를 넘겨 필요한 조각을 모두 받는다.
  await Promise.all([
    ...order.map((tier) => document.fonts.load(tierFont(base, tier), input.lines.map((line) => textOf(line, tier)).join('') + ' ')),
    document.fonts.load(titleFont(base), input.title + ' '),
    document.fonts.load(artistFont(base), input.artist + ' '),
  ]);

  const context = new OffscreenCanvas(1, 1).getContext('2d')!;
  const blocks: Block[] = [];
  let y = 0;
  for (const line of input.lines) {
    const rows: Row[] = [];
    let size = 0;
    for (const tier of order) {
      const text = textOf(line, tier);
      if (!text) continue;
      context.font = tierFont(base, tier);
      for (const row of wrap(context, text, LYRIC_WIDTH * unit)) {
        rows.push({ text: row, tier, y: (size + tiers[tier].row / 2) * unit });
        size += tiers[tier].row;
      }
    }
    if (!rows.length) {
      // 간주는 자리를 차지하지 않고, 직전 줄 위치에 머문다.
      blocks.push({ rows, center: blocks.at(-1)?.center ?? 0 });
      continue;
    }
    for (const row of rows) row.y -= (size / 2) * unit;
    blocks.push({ rows, center: (y + size / 2) * unit });
    y += size + LYRIC_GAP;
  }

  context.font = titleFont(base);
  const titleRows = clampRows(wrap(context, input.title, COVER * unit), 2);
  context.font = artistFont(base);
  const artistRows = clampRows(wrap(context, input.artist, COVER * unit), 1);

  return { ...input, width, height, unit, tiers, background: paintBackground(input.cover, width, height), blocks, titleRows, artistRows };
}

const easeOut = (value: number) => 1 - (1 - value) ** 3;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (value: number) => value * value * (3 - 2 * value);

function drawSleeve(context: Context, scene: Scene, x: number, y: number) {
  const { unit: u, cover } = scene;
  const size = COVER * u;
  context.save();
  context.shadowColor = 'rgba(0, 0, 0, 0.45)';
  context.shadowBlur = 70 * u;
  context.shadowOffsetY = 26 * u;
  context.fillStyle = '#1b1816';
  context.beginPath();
  context.roundRect(x, y, size, size, 10 * u);
  context.fill();
  context.restore();

  context.save();
  context.beginPath();
  context.roundRect(x, y, size, size, 10 * u);
  context.clip();
  if (cover) {
    const side = Math.min(cover.width, cover.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(cover, (cover.width - side) / 2, (cover.height - side) / 2, side, side, x, y, size, size);
  } else {
    const [cx, cy] = [x + size / 2, y + size / 2];
    context.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    context.lineWidth = 1.5 * u;
    for (let radius = 90; radius < 290; radius += 10) {
      context.beginPath();
      context.arc(cx, cy, radius * u, 0, Math.PI * 2);
      context.stroke();
    }
    context.fillStyle = 'rgba(255, 255, 255, 0.16)';
    context.beginPath();
    context.arc(cx, cy, 70 * u, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}

/** time 시점의 화면을 그린다. 미리보기와 내보내기가 이 함수 하나를 함께 쓴다. */
export function drawScene(context: Context, scene: Scene, time: number, offset: number) {
  const { width, height, unit: u, blocks, lines } = scene;
  const driftX = (scene.background.width - width) * (0.5 + 0.5 * Math.sin(time / 19));
  const driftY = (scene.background.height - height) * (0.5 + 0.5 * Math.cos(time / 23));
  context.globalAlpha = 1;
  context.drawImage(scene.background, -driftX, -driftY);

  const coverX = (scene.side === 'left' ? MARGIN : 1920 - MARGIN - COVER) * u;
  const lyricX = (scene.side === 'left' ? MARGIN + COVER + GUTTER : MARGIN) * u;

  const captionHeight = 40 + scene.titleRows.length * 56 + scene.artistRows.length * 42 + 34;
  let y = ((1080 - COVER - captionHeight) / 2) * u;
  drawSleeve(context, scene, coverX, y);
  y += (COVER + 40) * u;

  context.textAlign = 'left';
  context.textBaseline = 'middle';
  context.fillStyle = '#fff';
  context.font = titleFont(scene);
  for (const row of scene.titleRows) {
    context.fillText(row, coverX, y + 28 * u);
    y += 56 * u;
  }
  context.globalAlpha = 0.72;
  context.font = artistFont(scene);
  for (const row of scene.artistRows) {
    context.fillText(row, coverX, y + 21 * u);
    y += 42 * u;
  }
  y += 26 * u;
  context.globalAlpha = 0.22;
  context.fillRect(coverX, y, COVER * u, 4 * u);
  context.globalAlpha = 0.9;
  context.fillRect(coverX, y, COVER * u * clamp01(time / scene.duration), 4 * u);

  if (!blocks.length) {
    context.globalAlpha = 1;
    return;
  }

  const now = time - offset + LEAD_SECONDS;
  const active = activeLineIndex(lines, now);
  let previous = active - 1;
  let progress = 1;
  if (active >= 0) {
    const next = lines[active + 1]?.time ?? Infinity;
    progress = easeOut(clamp01((now - lines[active].time) / Math.min(SWITCH_SECONDS, Math.max(0.05, next - lines[active].time))));
  } else previous = -1;
  const target = blocks[Math.max(0, active)].center;
  const origin = previous >= 0 ? blocks[previous].center : target;
  const scroll = origin + (target - origin) * progress;

  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    if (!block.rows.length) continue;
    const distance = block.center - scroll;
    const edge = smooth(clamp01((430 * u - Math.abs(distance)) / (150 * u)));
    if (edge <= 0) continue;
    const lit = index === active ? progress : index === previous ? 1 - progress : 0;
    const scale = 0.93 + 0.07 * lit;
    context.save();
    context.translate(lyricX, height * ANCHOR + distance);
    context.scale(scale, scale);
    for (const row of block.rows) {
      context.font = tierFont(scene, row.tier);
      context.globalAlpha = edge * (0.34 + 0.66 * lit) * scene.tiers[row.tier].alpha;
      context.fillText(row.text, 0, row.y);
    }
    context.restore();
  }
  context.globalAlpha = 1;
}
