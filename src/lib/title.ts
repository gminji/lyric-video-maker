export type SongGuess = { artist: string; title: string };

export type SourceMeta = {
  /** 영상 제목 또는 파일 이름 */
  title: string;
  /** 태그나 유튜브 뮤직 정보에 있는 정확한 값 */
  track?: string;
  artist?: string;
  uploader?: string;
};

const NOISE =
  /\b(?:official|m\/?v|music\s*video|video|audio|lyrics?|visuali[sz]er|teaser|performance|live\s*clip|color\s*coded|eng\s*sub|han\/?rom\/?eng|4k|hd|h\.?q|full\s*ver(?:sion)?)\b|뮤직\s*비디오|뮤비|가사|자막|음원|공식|고음질/i;
const BRACKETED = /\[[^\]]*\]|\([^)]*\)|【[^】]*】|「[^」]*」|<[^>]*>/g;
// music, video, audio는 실제 제목에도 쓰이므로(Don't Stop the Music) official 등과 붙어 있을 때만 지운다.
const TRAILING_NOISE =
  /\s+(?:official(?:\s+(?:music|lyrics?|hd|4k|m\/?v|video|audio|visuali[sz]er))*|(?:music|lyrics?)\s+video|m\/?v|lyrics|visuali[sz]er|teaser|live\s*clip|4k|hd|hq|뮤직\s*비디오|뮤비|가사|음원|공식)\s*$/i;
const FEATURING = /[([]\s*(?:feat|ft|with|prod)\b[^)\]]*[)\]]|\s(?:feat|ft|prod)\.\s*[^-–—_|'"‘“(]*/gi;
const QUOTED = /^(.+?)(?:\s*[「『](.+?)[」』]|(?<=[\s)\]])['‘“"](.+?)['’”"](?=$|[\s([]))/;
const SEPARATOR = /\s[-–—|_~]\s|\s*_\s*|\s[-–—]|[-–—]\s/;

function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/^[\s\-–—_|:]+|[\s\-–—_|:]+$/g, '').trim();
}

const stripBrackets = (text: string) => tidy(text.replace(BRACKETED, (group) => (NOISE.test(group) ? ' ' : group)).replace(FEATURING, ' '));

function stripNoise(text: string): string {
  let out = stripBrackets(text);
  for (let next = out.replace(TRAILING_NOISE, ''); next !== out; next = out.replace(TRAILING_NOISE, '')) out = next;
  return tidy(out);
}

function cleanUploader(name: string): string {
  return tidy(name.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\bofficial\b|\bchannel\b|공식/gi, ''));
}

/** 영상 제목이나 파일 이름에서 가수와 곡명을 추정한다. */
export function guessSong(meta: SourceMeta): SongGuess {
  if (meta.track) return { artist: tidy(meta.artist ?? ''), title: stripBrackets(meta.track) || tidy(meta.track) };

  const uploader = cleanUploader(meta.uploader ?? '');
  const base = tidy(meta.title.replace(/\.(?:mp3|m4a|aac|wav|flac|ogg|opus|webm|mp4)$/i, ''));
  const cleaned = stripNoise(base.replace(/^\d{1,3}[.)]\s+/, '')) || base;

  const quoted = cleaned.match(QUOTED);
  if (quoted) return { artist: tidy(quoted[1]), title: tidy(quoted[2] ?? quoted[3]) };

  const cut = cleaned.match(SEPARATOR);
  if (cut && cut.index! > 0) {
    const artist = tidy(cleaned.slice(0, cut.index));
    const title = tidy(cleaned.slice(cut.index! + cut[0].length));
    if (artist && title) return { artist, title };
  }
  return { artist: tidy(meta.artist ?? '') || uploader, title: cleaned };
}

/** "IU(아이유)" → ["IU", "아이유"]. 괄호가 없으면 원문 하나. */
export function variants(name: string): string[] {
  const inner = [...name.matchAll(/[([]([^)\]]+)[)\]]/g)].map((match) => tidy(match[1]));
  const outer = tidy(name.replace(/[([][^)\]]*[)\]]/g, ' '));
  const all = [outer, ...inner].filter(Boolean);
  return all.length ? [...new Set(all)] : [tidy(name)].filter(Boolean);
}

/** 검색어 후보. 앞쪽일수록 정확하다. */
export function buildQueries(guess: SongGuess, limit = 4): string[] {
  const titles = variants(guess.title);
  const artists = variants(guess.artist);
  if (!artists.length) return titles.slice(0, limit);
  const last = (list: string[]) => list[list.length - 1];
  const queries = [
    artists[0] + ' ' + titles[0],
    last(artists) + ' ' + last(titles),
    artists[0] + ' ' + last(titles),
    last(artists) + ' ' + titles[0],
  ];
  return [...new Set(queries)].slice(0, limit);
}

/** 사용자가 새 탭에서 가사를 찾아볼 검색 주소. 노래 이름의 글자에 맞는 말로 찾는다. */
export function lyricsSearchUrl({ artist, title }: SongGuess): string {
  const name = (artist + ' ' + title).trim();
  const word = /[가-힣]/.test(name) ? '가사' : /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(name) ? '歌詞' : 'lyrics';
  return 'https://www.google.com/search?' + new URLSearchParams({ q: name + ' ' + word });
}
