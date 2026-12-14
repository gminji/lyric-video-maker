export type LyricLine = { time: number; text: string; reading?: string; translation?: string };

const LEADING_TAG = /^\s*\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
const OFFSET_TAG = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i;
const WORD_TAG = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;

/** 웹에서 복사한 글에는 눈에 보이지 않는 글자나 빈칸처럼 보이는 글자가 섞여 있어, 빈 줄이 빈 줄로 읽히지 않는다. */
export const tidyRow = (row: string) => row.replace(/[\u{200b}\u{200e}\u{200f}\u{2060}\u{feff}]/gu, '').replace(/[\s\u{3164}\u{2800}]+/gu, ' ').trim();

/** LRC 본문을 시간순 가사 줄로 바꾼다. 빈 줄(간주)은 text가 ''인 줄로 남긴다. */
export function parseLrc(source: string): LyricLine[] {
  let shift = 0;
  const byTime = new Map<number, string[]>();

  for (const raw of source.split(/\r?\n/).map(tidyRow)) {
    const offset = raw.match(OFFSET_TAG);
    if (offset) {
      shift = Number(offset[1]) / 1000;
      continue;
    }
    const times: number[] = [];
    let rest = raw;
    for (let tag = rest.match(LEADING_TAG); tag; tag = rest.match(LEADING_TAG)) {
      const fraction = tag[3] ? Number('0.' + tag[3]) : 0;
      times.push(Number(tag[1]) * 60 + Number(tag[2]) + fraction);
      rest = rest.slice(tag[0].length);
    }
    const text = rest.replace(WORD_TAG, '').replace(/\s+/g, ' ').trim();
    for (const time of times) {
      const texts = byTime.get(time) ?? [];
      if (text) texts.push(text);
      byTime.set(time, texts);
    }
  }

  // 양수 offset은 가사를 앞당긴다(LRC 관례).
  return [...byTime]
    .map(([time, texts]) => ({ time: Math.max(0, time - shift), text: texts.join('\n') }))
    .sort((a, b) => a.time - b.time);
}

/** 시간이 붙지 않아 parseLrc가 읽지 않는 글. [ar:가수]나 [후렴]처럼 줄 전체가 괄호인 것은 빼고 센다. */
export const untimedRows = (source: string) => source.split(/\r?\n/).map(tidyRow).filter((row) => row && !LEADING_TAG.test(row) && !/^\[[^\]]*\]$/.test(row));

export function formatTime(seconds: number, decimals = 0): string {
  const unit = 10 ** decimals;
  const total = Math.round(Math.max(0, seconds) * unit) / unit;
  const minutes = Math.floor(total / 60);
  const rest = (total - minutes * 60).toFixed(decimals);
  return minutes + ':' + rest.padStart(decimals ? decimals + 3 : 2, '0');
}

export function formatLrc(lines: LyricLine[]): string {
  return lines
    .flatMap((line) => line.text.split('\n').map((text) => '[' + formatTime(line.time, 2).padStart(8, '0') + ']' + text))
    .join('\n');
}

/** time 시점에 불리는 줄의 번호. 첫 줄 이전이면 -1. */
export function activeLineIndex(lines: LyricLine[], time: number): number {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (lines[mid].time <= time) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}
