import { variants, type SongGuess } from './title.ts';

export type Track = {
  id: number;
  title: string;
  artist: string;
  album: string;
  duration: number;
  cover: string;
  /** 다른 나라 스토어에 등록된 같은 곡의 제목(アイドル / Idol) */
  aliases: string[];
};

export type LyricsCandidate = {
  id: number;
  title: string;
  artist: string;
  album: string;
  duration: number;
  lrc: string;
};

/** 시간이 없는 가사. 사용자가 노래를 들으며 시간을 맞춘다. */
export type PlainLyrics = Omit<LyricsCandidate, 'lrc'> & { text: string };

type Named = { title: string; artist: string; duration: number; aliases?: string[] };

export type Reference = { artists: string[]; titles: string[]; duration: number };

const compact = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

function bigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < text.length - 1; i++) out.add(text.slice(i, i + 2));
  return out;
}

export function similarity(a: string, b: string): number {
  const x = compact(a);
  const y = compact(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  if (short.length >= 2 && long.includes(short)) return 0.8;
  const p = bigrams(x);
  const q = bigrams(y);
  if (!p.size || !q.size) return 0;
  let shared = 0;
  for (const gram of p) if (q.has(gram)) shared++;
  return (2 * shared) / (p.size + q.size);
}

function bestSimilarity(names: string[], targets: string[]): number {
  return Math.max(0, ...names.flatMap((name) => targets.flatMap(variants).map((other) => similarity(name, other))));
}

const titleMatch = (item: Named, ref: Reference) => bestSimilarity(ref.titles, [item.title, ...(item.aliases ?? [])]);
const artistMatch = (item: Named, ref: Reference) => bestSimilarity(ref.artists, [item.artist]);

export function reference(guess: SongGuess, duration: number): Reference {
  return { artists: variants(guess.artist), titles: variants(guess.title), duration };
}

/** 길이 차이 점수: 2초 이내 4점, 30초 이상 차이 나면 0점. */
function durationScore(difference: number): number {
  if (difference <= 2) return 4;
  return Math.max(0, 4 * (1 - (difference - 2) / 28));
}

function score(item: Named, ref: Reference): number {
  return 3 * titleMatch(item, ref) + 2 * artistMatch(item, ref) + durationScore(Math.abs(item.duration - ref.duration));
}

/** 점수가 높은 순서. 점수가 같으면 검색 결과 순서를 따른다. */
export function rank<T extends Named>(items: T[], ref: Reference): T[] {
  return items
    .map((item, order) => ({ item, value: score(item, ref) - order * 0.01 }))
    .sort((a, b) => b.value - a.value)
    .map(({ item }) => item);
}

/** 이름이 맞거나, 표기 언어가 달라도 길이가 사실상 같으면 같은 곡으로 본다. */
export function isConfident(item: Named, ref: Reference): boolean {
  const title = titleMatch(item, ref);
  const artist = artistMatch(item, ref);
  const difference = Math.abs(item.duration - ref.duration);
  if (title >= 0.6 && (artist >= 0.5 || !ref.artists.length)) return true;
  return difference <= 2 && (title >= 0.6 || artist >= 0.5);
}

/** 찾은 곡의 이름을 더해, 한글·영문 표기가 다른 자료도 같은 곡으로 알아보게 한다. */
export function widen(ref: Reference, found: Named): Reference {
  return {
    ...ref,
    artists: [...new Set([...ref.artists, ...variants(found.artist)])],
    titles: [...new Set([...ref.titles, ...[found.title, ...(found.aliases ?? [])].flatMap(variants)])],
  };
}
