import { isConfident, rank, reference, widen, type LyricsCandidate, type PlainLyrics, type Reference, type Track } from './match.ts';
import { splitPlain } from './tapping.ts';
import { buildQueries, type SongGuess } from './title.ts';

type ItunesSong = {
  trackId: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  trackTimeMillis?: number;
  artworkUrl100?: string;
};

type LrclibRecord = {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string | null;
  duration: number;
  syncedLyrics: string | null;
  plainLyrics: string | null;
};

export type SongLookup = {
  tracks: Track[];
  lyrics: LyricsCandidate[];
  /** 시간 없이 글만 있는 가사 */
  plains: PlainLyrics[];
  /** 자동으로 골라도 될 만큼 확실한 후보. 없으면 사용자가 고른다. */
  track: Track | null;
  lyric: LyricsCandidate | null;
  plain: PlainLyrics | null;
  warnings: string[];
};

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (response.status === 429) throw new Error('요청이 많아 잠시 막혔습니다. 1분쯤 뒤에 다시 찾아 주세요.');
  if (!response.ok) throw new Error(new URL(url).host + ' 응답 오류 ' + response.status);
  return (await response.json()) as T;
}

/** 일본 곡은 일본 스토어에서 원래 제목을 함께 얻는다. 한국 스토어는 검색 결과를 주지 않아 쓰지 않는다. */
const storesFor = (query: string) => (/[぀-ヿ]/.test(query) ? ['JP', 'US'] : ['US']);

async function searchTracks(query: string, signal: AbortSignal): Promise<Track[]> {
  const pages = await Promise.all(
    storesFor(query).map((country) => {
      const params = new URLSearchParams({ term: query, media: 'music', entity: 'song', limit: '10', country });
      return getJson<{ results: ItunesSong[] }>('https://itunes.apple.com/search?' + params, signal);
    }),
  );
  const tracks = new Map<number, Track>();
  for (const song of pages.flatMap((page) => page.results)) {
    if (!song.trackName || !song.artworkUrl100) continue;
    const known = tracks.get(song.trackId);
    if (known) known.aliases.push(song.trackName);
    else
      tracks.set(song.trackId, {
        id: song.trackId,
        title: song.trackName,
        artist: song.artistName ?? '',
        album: song.collectionName ?? '',
        duration: (song.trackTimeMillis ?? 0) / 1000,
        cover: song.artworkUrl100.replace(/\/\d+x\d+bb\./, '/1200x1200bb.'),
        aliases: [],
      });
  }
  return [...tracks.values()];
}

type Found = LyricsCandidate | PlainLyrics;
const isTimed = (item: Found): item is LyricsCandidate => 'lrc' in item;
const isPlain = (item: Found): item is PlainLyrics => !isTimed(item);

async function searchLyrics(query: string, signal: AbortSignal): Promise<Found[]> {
  const records = await getJson<LrclibRecord[]>('https://lrclib.net/api/search?' + new URLSearchParams({ q: query }), signal);
  return records.flatMap((record): Found[] => {
    const song = { id: record.id, title: record.trackName, artist: record.artistName, album: record.albumName ?? '', duration: record.duration };
    if (record.syncedLyrics) return [{ ...song, lrc: record.syncedLyrics }];
    return record.plainLyrics && splitPlain(record.plainLyrics).length ? [{ ...song, text: record.plainLyrics }] : [];
  });
}

const CLOSE_SECONDS = 3;
const closeTo = (item: { duration: number }, duration: number) => Math.abs(item.duration - duration) <= CLOSE_SECONDS;

export async function lookupSong(guess: SongGuess, duration: number, signal: AbortSignal): Promise<SongLookup> {
  const warnings = new Set<string>();
  const queries = buildQueries(guess);
  const base = reference(guess, duration);

  /**
   * 검색어를 하나씩 시도하고, 충분한 결과가 모이면 멈춘다(공개 API에 요청을 몰아 보내지 않기 위해).
   * 한쪽 서비스가 막혀도 다른 쪽 결과는 쓸 수 있도록 실패는 경고로 남긴다.
   */
  async function collect<T extends { id: number }>(
    label: string,
    terms: string[],
    search: (query: string, signal: AbortSignal) => Promise<T[]>,
    enough: (found: T[]) => boolean,
  ): Promise<T[]> {
    const found = new Map<number, T>();
    for (const term of terms) {
      try {
        for (const item of await search(term, signal)) if (!found.has(item.id)) found.set(item.id, item);
      } catch (error) {
        signal.throwIfAborted();
        console.error(error);
        warnings.add(label + ' 검색 실패: ' + (error as Error).message);
        break;
      }
      if (enough([...found.values()])) break;
    }
    return [...found.values()];
  }

  const pickLyric = <T extends Found>(items: T[], ref: Reference) => rank(items, ref).find((item) => isConfident(item, ref)) ?? null;
  const lyricEnough = (ref: Reference) => (items: Found[]) => {
    const best = pickLyric(items.filter(isTimed), ref);
    return best !== null && closeTo(best, duration);
  };

  const [tracks, records] = await Promise.all([
    collect('앨범 표지', queries.slice(0, 2), searchTracks, (items) => items.some((item) => isConfident(item, base) && closeTo(item, duration))),
    collect('가사', queries, searchLyrics, lyricEnough(base)),
  ]);

  // 한글로 검색해도 iTunes는 영문 제목을 돌려주므로, 상위 결과의 길이까지 같으면 같은 곡으로 인정한다.
  // 뮤직비디오는 음원보다 긴 경우가 많아, 확인된 가사들의 길이와도 견준다.
  const pickTrack = (ref: Reference) => {
    const lengths = [duration, ...records.filter((item) => isTimed(item) && isConfident(item, ref)).map((item) => item.duration)];
    const sameLength = (item: Track) => lengths.some((length) => Math.abs(item.duration - length) <= 2);
    return rank(tracks, ref).find((item) => isConfident(item, ref)) ?? tracks.slice(0, 5).find(sameLength) ?? null;
  };

  let ref = base;
  const firstTrack = pickTrack(base);
  if (firstTrack && guess.artist) ref = widen(base, firstTrack);

  if (firstTrack && !lyricEnough(ref)(records)) {
    const query = buildQueries({ artist: firstTrack.artist, title: firstTrack.title }, 1)[0];
    if (!queries.includes(query)) {
      const extra = await collect('가사', [query], searchLyrics, () => true);
      const known = new Set(records.map((item) => item.id));
      records.push(...extra.filter((item) => !known.has(item.id)));
    }
  }

  // 가사에서 확인한 가수·곡명으로 표지를 한 번 더 맞춘다(곡명만 알 때 다른 가수의 표지를 고르지 않도록).
  const lyrics = records.filter(isTimed);
  // 같은 글이 여러 번 등록된 경우가 많아 하나만 남긴다.
  const plains = rank(records.filter(isPlain), ref).filter((item, index, all) => all.findIndex((other) => other.text === item.text) === index);
  const lyric = pickLyric(lyrics, ref);
  const plain = pickLyric(plains, ref);
  if (lyric) ref = widen(ref, lyric);
  return {
    tracks: rank(tracks, ref), lyrics: rank(lyrics, ref), plains: rank(plains, ref),
    track: pickTrack(ref), lyric, plain, warnings: [...warnings],
  };
}
