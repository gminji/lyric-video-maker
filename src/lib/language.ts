import { franc } from 'franc-min';
import type { LyricLine } from './lrc.ts';

/** 보는 사람의 언어로 고를 수 있는 것 */
export const VIEWER_LANGUAGES = { ko: '한국어', en: 'English', ja: '日本語', zh: '中文', es: 'Español' } as const;
export type ViewerLanguage = keyof typeof VIEWER_LANGUAGES;

const LATIN: Record<string, string> = {
  eng: 'en', spa: 'es', fra: 'fr', deu: 'de', por: 'pt', ita: 'it', ind: 'id', vie: 'vi', nld: 'nl', pol: 'pl', tur: 'tr', swe: 'sv',
};

const NAMES: Record<string, string> = {
  ...VIEWER_LANGUAGES, en: '영어', ja: '일본어', zh: '중국어', es: '스페인어', fr: '프랑스어', de: '독일어', pt: '포르투갈어', it: '이탈리아어',
  id: '인도네시아어', vi: '베트남어', nl: '네덜란드어', pl: '폴란드어', tr: '튀르키예어', sv: '스웨덴어', ru: '러시아어', th: '태국어', ar: '아랍어',
};
export const languageName = (language: string) => NAMES[language] ?? language;

const READABLE = new Set(['ko', 'en', 'ja', 'zh']);

/** 발음 표기를 만들 수 있는 조합인지. 로마자를 읽는 사람에게 영어 발음은 따로 적지 않는다. */
export const canRead = (language: string, viewer: ViewerLanguage) =>
  READABLE.has(language) && language !== viewer && (viewer === 'ko' || language !== 'en');

export type SongLanguages = {
  main: string;
  /** 로마자로 된 줄의 언어 */
  latin: string;
  /** 한자만 있는 줄의 언어 */
  han: string;
};

/**
 * 글자로 바로 알 수 있는 언어. 한자와 로마자는 여러 언어가 함께 써서 따로 구분한다.
 * 번역이 함께 적힌 가사는 첫 줄이 원문이므로 첫 줄만 본다.
 */
export function scriptOf(lyric: string): string | null {
  const text = lyric.split('\n')[0];
  if (/[가-힣]/.test(text)) return 'ko';
  if (/[぀-ヿ]/.test(text)) return 'ja';
  if (/\p{Script=Han}/u.test(text)) return 'han';
  if (/\p{Script=Cyrillic}/u.test(text)) return 'ru';
  if (/\p{Script=Thai}/u.test(text)) return 'th';
  if (/\p{Script=Arabic}/u.test(text)) return 'ar';
  return /\p{Script=Latin}/u.test(text) ? 'latin' : null;
}

export function detectSong(lines: LyricLine[]): SongLanguages {
  const counts = new Map<string, number>();
  for (const { text } of lines) {
    const script = scriptOf(text);
    if (script) counts.set(script, (counts.get(script) ?? 0) + 1);
  }
  const latinText = lines.filter(({ text }) => scriptOf(text) === 'latin').map(({ text }) => text.split('\n')[0]).join('\n');
  // 짧은 글은 판별이 부정확하므로 노래에 가장 흔한 영어로 본다.
  const latin = latinText.length < 80 ? 'en' : (LATIN[franc(latinText, { only: Object.keys(LATIN) })] ?? 'en');
  const han = counts.has('ja') ? 'ja' : 'zh';
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  const resolve = (script: string) => (script === 'latin' ? latin : script === 'han' ? han : script);

  // 한국·일본 노래에는 영어 줄이 많이 섞이므로, 다른 글자가 4분의 1을 넘으면 그쪽을 노래의 언어로 본다.
  const merged = new Map<string, number>();
  for (const [script, count] of counts) merged.set(resolve(script), (merged.get(resolve(script)) ?? 0) + count);
  const ranked = [...merged].sort((a, b) => b[1] - a[1]);
  const native = ranked.find(([language, count]) => language !== latin && count >= total / 4);
  return { main: native?.[0] ?? ranked[0]?.[0] ?? 'en', latin, han };
}

export function languageOf(text: string, song: SongLanguages): string | null {
  const script = scriptOf(text);
  return script === 'latin' ? song.latin : script === 'han' ? song.han : script;
}

/** 원문과 번역이 같은 시각에 함께 적힌 가사를 나눈다. */
export function splitBilingual(text: string, viewer: ViewerLanguage, song: SongLanguages): { original: string; translation?: string } {
  const rows = text.split('\n');
  const own = rows.slice(1).filter((row) => languageOf(row, song) === viewer);
  if (!own.length || languageOf(rows[0], song) === viewer) return { original: text };
  return { original: rows.filter((row) => !own.includes(row)).join('\n'), translation: own.join('\n') };
}
