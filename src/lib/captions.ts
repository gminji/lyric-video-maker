import { scriptOf } from './language.ts';
import type { LyricLine } from './lrc.ts';

/** 영상을 올린 사람이 직접 단 자막의 목록. 유튜브가 자동으로 만든 자막은 노래에서 틀린 곳이 많아 넣지 않는다. */
export type CaptionTracks = {
  /** 자막 코드 → 유튜브에 적힌 이름 */
  names: Record<string, string>;
  /** 영상에서 쓰는 말 */
  spoken?: string;
};

/** 유튜브 자막 파일(json3)에서 쓰는 부분 */
export type Json3 = { events?: { tStartMs?: number; dDurationMs?: number; segs?: { utf8?: string }[] }[] };

const INTERLUDE_SECONDS = 5;

const baseOf = (code: string) => code.split('-')[0].toLowerCase();

/**
 * 노래를 부르는 언어의 자막을 고른다. 번역은 따로 붙일 수 있으므로 원문이 먼저다.
 * 유튜브가 알아들은 말(spoken)은 한국 노래를 영어로 보는 등 자주 틀리므로 제목의 글자를 먼저 본다.
 * 둘이 엇갈리거나 원문 자막이 없는 영상이면 unsure로 알린다.
 */
export function pickCaption({ names, spoken }: CaptionTracks, videoTitle: string): { code: string; unsure: boolean } {
  const codes = Object.keys(names);
  const find = (wanted: string) => codes.find((code) => code === wanted) ?? codes.find((code) => baseOf(code) === wanted);
  const titled = /[가-힣]/.test(videoTitle) ? 'ko' : /[぀-ヿ]/.test(videoTitle) ? 'ja' : undefined;
  const sung = [titled, spoken && baseOf(spoken)].filter((language) => language !== undefined);
  const originals = new Set(sung.map(find).filter((code) => code !== undefined));
  const [original] = originals;
  if (original) return { code: original, unsure: originals.size > 1 };
  return { code: ['ko', 'en', 'ja', 'zh'].map(find).find(Boolean) ?? codes[0], unsure: sung.length > 0 };
}

const languageNames = new Intl.DisplayNames(['ko'], { type: 'language' });

/** 같은 언어의 자막이 여러 개면 코드에 임의의 글자가 붙으므로, 그때는 유튜브에 적힌 이름을 쓴다. */
export const captionLabel = (code: string, name: string) =>
  /^[a-z]{2,3}(?:-(?:[A-Z]{2}|[A-Z][a-z]{3}|\d{3}))?$/.test(code) ? languageNames.of(code)! : name;

/** 음표 기호와 [음악] 같은 소리 설명은 가사가 아니다. 괄호 ( )는 코러스에 쓰이므로 남긴다. */
function rowsOf(text: string): string[] {
  return text
    .split('\n')
    .map((row) => row.replace(/[\u{200b}\u{200e}\u{200f}\u{feff}♪♫♬♩]/gu, '').replace(/\s+/g, ' ').trim())
    .filter((row) => row && !/^\[[^\]]*\]$/.test(row));
}

export function captionLines(source: Json3): LyricLine[] {
  const events = (source.events ?? [])
    .map((event) => ({
      start: (event.tStartMs ?? 0) / 1000,
      end: ((event.tStartMs ?? 0) + (event.dDurationMs ?? 0)) / 1000,
      rows: rowsOf((event.segs ?? []).map((seg) => seg.utf8 ?? '').join('')),
    }))
    .filter((event) => event.rows.length)
    .sort((a, b) => a.start - b.start);

  // 원문과 번역을 위아래로 따로 보내는 자막은 같은 시각의 글을 한 줄로 모은다.
  const scenes: { start: number; end: number; rows: string[] }[] = [];
  for (const event of events) {
    const last = scenes.at(-1);
    if (last?.start === event.start) {
      last.rows.push(...event.rows.filter((row) => !last.rows.includes(row)));
      last.end = Math.max(last.end, event.end);
    } else scenes.push(event);
  }

  // 글자색이 바뀌는 노래방식 자막은 같은 줄을 짧게 끊어 여러 번 보낸다.
  const cues: typeof scenes = [];
  let latest = 0;
  for (const scene of scenes) {
    const last = cues.at(-1);
    if (last && scene.start - latest < 1 && scene.rows.join('\n') === last.rows.join('\n')) last.end = Math.max(last.end, scene.end);
    else cues.push(scene);
    latest = scene.start;
  }

  // 원문과 번역을 함께 적은 자막이면 줄을 나눈 채 두고, 아니면 한 문장을 두 줄로 나눈 것이므로 잇는다.
  const mixed = (rows: string[]) => new Set(rows.map(scriptOf).filter(Boolean)).size > 1;
  const bilingual = cues.filter((cue) => mixed(cue.rows)).length > cues.length / 2;

  return cues.flatMap((cue, index) => {
    const line = { time: cue.start, text: cue.rows.join(bilingual && mixed(cue.rows) ? '\n' : ' ') };
    const next = cues[index + 1];
    const pause = cue.end > cue.start && (!next || next.start - cue.end >= INTERLUDE_SECONDS);
    return pause ? [line, { time: cue.end, text: '' }] : [line];
  });
}
