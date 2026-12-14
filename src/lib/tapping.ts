import { tidyRow, type LyricLine } from './lrc.ts';
import { similarity } from './match.ts';

/** 노래를 들으며 줄마다 시작 시각을 찍는 중의 상태. marks는 지금까지 찍은 줄이고, 간주는 text가 ''이다. */
export type Tapping = { texts: string[]; marks: LyricLine[] };

/** 시간 없는 가사를 줄로 나눈다. 문단 사이 빈 줄과 [Chorus] 같은 표시는 부르는 줄이 아니다. */
export function splitPlain(source: string): string[] {
  return source
    .split(/\r?\n/)
    .map(tidyRow)
    .filter((row) => row && !/^\[[^\]]*\]$/.test(row));
}

export const tapPlain = (source: string): Tapping => ({ texts: splitPlain(source), marks: [] });

/** 이미 시간이 있는 가사를 다시 맞춘다. 싱크 조정값은 줄마다의 시간에 합친다. */
export const tapTimed = (lines: LyricLine[], offset: number): Tapping => ({
  texts: lines.filter((line) => line.text).map((line) => line.text),
  marks: lines.map(({ time, text }) => ({ time: round(Math.max(0, time + offset)), text })),
});

const round = (time: number) => Math.round(time * 100) / 100;

/** 다음에 찍을 줄의 번호. 다 찍었으면 texts.length */
export const nextIndex = ({ marks }: Tapping) => marks.filter((mark) => mark.text).length;

/** 이미 찍은 구간을 다시 듣는 중에 누른 것은 무시한다. 다시 찍으려면 redoFrom으로 지운다. */
const isBehind = ({ marks }: Tapping, time: number) => marks.length > 0 && round(time) <= marks.at(-1)!.time;

export function markLine(tapping: Tapping, time: number): Tapping {
  const text = tapping.texts[nextIndex(tapping)];
  if (text === undefined || isBehind(tapping, time)) return tapping;
  return { ...tapping, marks: [...tapping.marks, { time: round(time), text }] };
}

export function markPause(tapping: Tapping, time: number): Tapping {
  if (!tapping.marks.at(-1)?.text || isBehind(tapping, time)) return tapping;
  return { ...tapping, marks: [...tapping.marks, { time: round(time), text: '' }] };
}

export const redoFrom = (tapping: Tapping, index: number): Tapping => ({ ...tapping, marks: tapping.marks.slice(0, index) });

/** 이보다 비슷하면 같은 줄을 고친 것으로 본다. 짧은 줄은 어미만 바꿔도 절반쯤만 같다. */
const SIMILAR = 0.35;

/**
 * 고친 글의 각 줄이 원래 몇 번째 줄이었는지 찾는다. 새로 쓴 줄은 undefined.
 * 같은 줄과 비슷한 줄을 순서대로 가장 많이 잇고, 그 사이에 남은 줄은 개수가 같을 때만 차례로 잇는다.
 */
function matchLines(before: string[], after: string[]): (number | undefined)[] {
  const worth = before.map((a) => after.map((b) => (a === b ? 2 : Math.max(0, similarity(a, b) - SIMILAR))));
  const best = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], worth[i][j] ? worth[i][j] + best[i + 1][j + 1] : 0);
    }
  }

  const origin = new Array<number | undefined>(after.length).fill(undefined);
  let i = 0;
  let j = 0;
  let gap = { i: 0, j: 0 };
  const closeGap = () => {
    if (i - gap.i === j - gap.j) for (let step = 0; step < j - gap.j; step++) origin[gap.j + step] = gap.i + step;
  };
  while (i < before.length && j < after.length) {
    if (worth[i][j] && best[i][j] === worth[i][j] + best[i + 1][j + 1]) {
      closeGap();
      origin[j++] = i++;
      gap = { i, j };
    } else if (best[i][j] === best[i + 1][j]) i++;
    else j++;
  }
  i = before.length;
  j = after.length;
  closeGap();
  return origin;
}

/**
 * 글을 고쳐도 맞춘 시간을 되도록 지킨다. 낱말을 고치거나 줄을 지운 것은 그대로 이어지고,
 * 줄을 새로 끼워 넣으면 그 줄부터 시간이 비므로 뒤쪽 시간(lost줄)은 다시 맞춰야 한다.
 */
export function replaceTexts({ texts, marks }: Tapping, source: string): { tapping: Tapping; lost: number } {
  const next = splitPlain(source);
  const origin = matchLines(texts, next);
  const times: number[] = [];
  /** 원래 줄 번호 → 그 줄 뒤에 온 간주의 시각. 첫 줄보다 앞이면 -1 */
  const pauses = new Map<number, number>();
  for (const mark of marks) {
    if (mark.text) times.push(mark.time);
    else if (!pauses.has(times.length - 1)) pauses.set(times.length - 1, mark.time);
  }
  const timed = (index: number | undefined): index is number => index !== undefined && index < times.length;
  const stop = origin.findIndex((index) => !timed(index));
  const kept = (stop < 0 ? origin : origin.slice(0, stop)) as number[];

  const result: LyricLine[] = [];
  const addPause = (from: number, to: number) => {
    for (let index = from; index < to; index++) {
      const time = pauses.get(index);
      if (time !== undefined) return void result.push({ time, text: '' });
    }
  };
  addPause(-1, kept.length ? 0 : -1);
  kept.forEach((index, line) => {
    result.push({ time: times[index], text: next[line] });
    addPause(index, kept[line + 1] ?? (stop < 0 ? texts.length : index + 1));
  });
  // 이어지는 줄이 하나도 없으면 다른 가사로 바꾼 것이므로 맞춘 시간을 모두 잃는다.
  const lost = kept.length ? origin.slice(kept.length).filter(timed).length : times.length;
  return { tapping: { texts: next, marks: result }, lost };
}
