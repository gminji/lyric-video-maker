import { scriptOf } from './language.ts';
import { tidyRow } from './lrc.ts';

/** 제목 줄이 가리키는 것. other는 번역, 발음, 수록곡처럼 원문 가사가 아닌 글 */
type Heading = 'lyrics' | 'other';
/** afterLine은 앞 글과 구분선으로만 나뉜 글 */
type Block = { heading: Heading | null; afterLine: boolean; rows: string[] };
/** 빈 줄로 나뉜 연. gap은 앞 연과의 사이에 있는 빈 줄 수 */
type Stanza = { gap: number; rows: string[] };

/** '가사'라고 적힌 글은 조금만 있어도 되지만, 그런 표시가 없으면 짧은 소개글과 헷갈리지 않을 만큼 길어야 한다. */
const MIN_LABELED = 4;
const MIN_UNLABELED = 10;
/** 한글·한자·가나를 2칸으로 센 폭. 표시 없는 글에서 이보다 긴 줄이 이어지면 소개글로 본다. */
const MAX_WIDTH = 72;

// 한 줄만 있어도 가사가 끝났다고 볼 수 있는 것
const LINK = /https?:|www\.|\S@\S|(?:^|\s)#[^\s\d]|^\S+\.(?:com|net|co\.kr)\b/i;
const NOTICE = /[©℗ⓒ]|구독|저작권|subscribe|copyright|チャンネル登録/i;
const CREDIT =
  /^(?:작사|작곡|편곡|작\/편곡|作詞|作曲|編曲)|^(?:노래|가수|제목|곡명|앨범|아티스트|발매|歌|唄|vocals?|music|lyrics?|words|artist|album|title|song)\s?(?:[:：]|-\s)|^(?:lyrics?|music|words|videos?|photos?|images?|artwork|illustrated|written|composed|produced|arranged|directed|performed|mixed|mastered)(?:(?:\s?[&,/]\s?|\sand\s)[^\s&,/]+)*\sby\b/i;
const TAIL_LABEL = /^(?:tags?|follow|contact|links?|credits?|staff|cast|listen|stream|download|태그|문의|크레딧)(?:\s[^:：]{1,20})?\s?[:：]$/i;
const SEPARATOR = /^(?:[^\p{L}\p{N}.…♪♫♬♩]{2,}|[.…\s]{6,}|[ーㅡ―─\s]{3,})$/u;

// 가사에도 나올 수 있어서, 비슷한 줄이 이어질 때만 가사가 아니라고 보는 것
const PAIR = /^([^:：]{1,40})[:：]\s?\S/;
const CLOCK = /^\[?\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]?\s*/;
const DATE = /^\d{4}[.\/年-]\s?\d{1,2}/;
const BULLET = /^(?:\p{Extended_Pictographic}|[▶→◆◇■□●○▼★☆・•*※-]|\d{1,2}(?:[.)]|\s)\s?\S)/u;

/** '■ 공연 안내' 같은 작은 제목 */
const MARKED = /^[▶→◆◇■□●○▼]/;
/** 'Storyboard：'처럼 홀로 적힌 이름 */
const LABEL = /^\S+(?:\s\S+){0,2}\s?[:：]$/;

const BRACKETED = /^(?:\[.*\]|【.*】|《.*》|〈.*〉|＜.*＞|<.*>)$/;
const OTHER_PART = /\b(?:credits?|cast|staff|listen|info|follow|links?|notice)\b|크레딧|출연|제작|듣기|정보|공지/i;
const TRACK_LIST = /収録|曲目|セットリスト|set ?list|track ?list|수록곡|트랙 ?리스트|셋리스트/i;
const SONG_PART = /^(?:(?:pre|post|rap|verse|chorus|bridge|intro|outro|refrain|hook|interlude|instrumental|repeat|후렴|벌스|브릿지|간주|전주|후주|코러스|サビ|[1-9]절)\s?)+(?:x?\d{1,2})?$/i;
/** 소개글의 말투. 가사에도 나오지만 여러 줄에 걸쳐 되풀이되지는 않는다. */
const POLITE = /(?:니다|세요|습니까|ます|ました|ません|です)[^\p{L}\p{N}]*$|[가-힣],$/u;
/** 태그나 만든 사람 목록에 되풀이되는 말 */
const LISTED = /\b(?:lyrics?|mv|cover|karaoke|audio|teaser|remix|inst|piano|guitars?|drums?|bass|keyboards?|strings|mix(?:ing|ed)|master(?:ing|ed)|record(?:ing|ed)|director|engineer|studio)\b|가사|커버/i;
/** 영상을 올린 사람이 보는 사람에게 하는 말 */
const TALK = /감사합니다|부탁드|영상|채널|댓글|시청|(?:thank you|thanks) for|comment|ご視聴|ありがとうございます/i;

const LYRICS = /^(?:노래|원곡|한글|한국어|日本語)?(?:가사|노랫말|노래말|lyrics?|letra|歌詞|歌词)(?:입니다|전문|全文)?$/i;
/** 원문, 발음, 번역을 나눠 적을 때 원문에 붙이는 이름 */
const ORIGINAL = /^(?:원문|한글|한국어|hangul|korean|original|日本語|japanese)$/i;
const TAGS = /^(?:tags?|태그)\s?[:：]$/i;
/** 'A: B' 꼴에서 A가 만든 사람의 역할인지 */
const ROLE = /guitar|bass|drum|piano|keyboard|vocal|chorus|mix|master|record|direct|produc|engineer|camera|edit|design|기타|베이스|드럼|건반|보컬|코러스|믹싱|마스터링|녹음|연출|감독|촬영|편집|디자인|제작|유통|기획|매니지먼트|監督|撮影|編集|制作|録音/i;
const NOT_ORIGINAL = /번역|해석|발음|독음|訳$|翻譯|翻译|translat|romaji|romani[sz]|pinyin|^trans$/i;

const wordsOf = (row: string): string[] => row.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*/gu) ?? [];
const isHard = (row: string) => [LINK, NOTICE, CREDIT, TAIL_LABEL].some((pattern) => pattern.test(row));
const widthOf = (row: string) =>
  [...row].reduce((sum, char) => sum + (/[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(char) ? 2 : 1), 0);
const isSoft = (row: string) => [PAIR, CLOCK, DATE, BULLET, /[:：]$/].some((pattern) => pattern.test(row)) || widthOf(row) > MAX_WIDTH;

/** 긴 랩 한 줄은 가사에도 있다. 한글이나 한자로 된 긴 줄 옆에 제법 긴 줄이 또 있으면 소개글이다. */
const isProse = (row: string, rows: string[], index: number) =>
  widthOf(row) > MAX_WIDTH && scriptOf(row) !== 'latin' && [rows[index - 1], rows[index + 1]].some((other) => other && widthOf(other) > MAX_WIDTH * 0.6);

/** '가수 - 제목 [가사]' 같은 영상 제목이나 '네가 부르던 노래 가사' 같은 소절은 글의 제목으로 보지 않는다. */
function headingOf(row: string): Heading | null {
  if (LINK.test(row) || /\s[-–—|]\s/.test(row)) return null;
  if (TRACK_LIST.test(row)) return 'other';
  const words = wordsOf(row);
  const last = words.at(-1);
  if (!last || words.length > 4) return null;
  const decorated = /[^\p{L}\p{N}\s.,!?'’]/u.test(row);
  if (words.length > (decorated ? 4 : 2) && !LYRICS.test(words[0])) return null;
  const certain = decorated || words.some((word) => LYRICS.test(word));
  if (certain ? words.some((word) => NOT_ORIGINAL.test(word)) : NOT_ORIGINAL.test(last)) return 'other';
  if (words.length <= 2 && /^(?:english|영어|英語)$/i.test(words[0])) return 'other';
  if (words.length === 1 && decorated && ORIGINAL.test(last)) return 'lyrics';
  const rest = words.slice(1).every((word) => LYRICS.test(word) || /^(?:전문|원문|한글|한국어|korean|below)$/i.test(word));
  // 태그를 줄마다 적은 'Perfect Lyrics'는 제목이 아니다.
  const named = words.length <= 2 && LYRICS.test(last) && (decorated || (ORIGINAL.test(words[0]) || /^(?:full|official|전체|노래)$/i.test(words[0])));
  return (LYRICS.test(words[0]) && rest) || named ? 'lyrics' : null;
}

/** 곡명, 사람 이름, [민지] 같은 줄은 가사에도 크레딧에도 있어서 가사라는 근거로 세지 않는다. */
function isTelling(row: string): boolean {
  if (BRACKETED.test(row) || /\s[-–—|]+\s/.test(row)) return false;
  const words = wordsOf(row).filter((word) => /\p{L}/u.test(word));
  if (words.length >= 3 && new Set(words).size === words.length && words.every((word) => /^[가-힣]{3}$/.test(word))) return false;
  return words.some((word) => !/^['’]?\p{Lu}/u.test(word));
}

function stanzasOf(rows: string[]): Stanza[] {
  const stanzas: Stanza[] = [];
  let gap = 1;
  for (const row of rows) {
    if (!row) gap++;
    else {
      if (gap || !stanzas.length) stanzas.push({ gap, rows: [] });
      stanzas.at(-1)!.rows.push(row);
      gap = 0;
    }
  }
  return stanzas;
}

/** 앞뒤에 붙은 곡명, 앨범 이름, 한 줄 소개를 떼어 낸다. */
function trim(stanzas: Stanza[]): Stanza[] {
  const usual = Math.min(...stanzas.slice(1).map((stanza) => stanza.gap));
  const sung = new Set(stanzas.flatMap((stanza) => stanza.rows).filter(isTelling).flatMap(wordsOf));
  const isName = (rows: string[]) => !rows.some((row) => isTelling(row) || (/\p{L}/u.test(row) && wordsOf(row).every((word) => sung.has(word))));
  const isExtra = ({ rows }: Stanza, gap: number) => isName(rows) || (rows.length === 1 && (gap > usual || widthOf(rows[0]) > MAX_WIDTH));
  let start = 0;
  let end = stanzas.length;
  while (start < end && isExtra(stanzas[start], stanzas[start + 1]?.gap ?? 0)) start++;
  while (end > start && isExtra(stanzas[end - 1], end - 1 > start ? stanzas[end - 1].gap : 0)) end--;
  return stanzas.slice(start, end);
}

/**
 * 이어진 'A: B' 줄이 만든 사람의 목록(credit)인지, '남: … / 여: …'처럼 나눠 부르는 가사(duet)인지 줄마다 적는다.
 * 어느 쪽인지 모르면 비워 둔다.
 */
function pairKinds(rows: string[]): ('credit' | 'duet' | undefined)[] {
  const kinds = new Array<'credit' | 'duet' | undefined>(rows.length).fill(undefined);
  const keys = rows.map((row) => (isHard(row) ? undefined : row.match(PAIR)?.[1].trim()));
  for (let start = 0, end = 0; start < rows.length; start = end + 1) {
    end = start;
    while (keys[end] !== undefined) end++;
    const run = keys.slice(start, end) as string[];
    const distinct = new Set(run).size;
    if (run.some((key) => ROLE.test(key)) || (distinct === run.length && run.length >= 5)) kinds.fill('credit', start, end);
    else if (distinct < run.length) kinds.fill('duet', start, end);
  }
  return kinds;
}

function splitBlocks(rows: string[]): Block[] {
  const filled = rows.filter(Boolean);
  const kinds = pairKinds(filled);
  const soft = filled.map((row, index) => kinds[index] !== 'duet' && isSoft(row));
  const near = (index: number, test: (row: string) => boolean) => [filled[index - 1], filled[index + 1]].some((row) => row !== undefined && test(row));
  const blocks: Block[] = [{ heading: null, afterLine: false, rows: [] }];
  let index = -1;
  for (const row of rows) {
    const current = blocks.at(-1)!;
    if (!row) {
      current.rows.push(row);
      continue;
    }
    index++;
    const start = (heading: Heading | null, afterLine = false) => blocks.push({ heading, afterLine, rows: [] });
    const labeled = current.heading === 'lyrics';
    if (TAGS.test(row)) break;
    const heading = headingOf(row);
    if (heading) start(heading);
    else if (SONG_PART.test(wordsOf(row).join(' '))) continue;
    else if (BRACKETED.test(row)) {
      if (OTHER_PART.test(row) || (!labeled && !row.startsWith('['))) start(null);
      else if (!labeled) current.rows.push(row);
    } else if (SEPARATOR.test(row)) start(null, true);
    else if (isHard(row)) {
      // 링크 바로 위에 따로 놓인 한 줄은 '공식 인스타그램' 같은 링크의 이름이다.
      if (LINK.test(row) && current.rows.at(-1) && !current.rows.at(-2)) current.rows.pop();
      start(null);
    } else if (labeled) {
      if (kinds[index] === 'credit' || (DATE.test(row) && near(index, (other) => DATE.test(other)))) start(null);
      else current.rows.push(CLOCK.test(row) && near(index, (other) => CLOCK.test(other)) ? row.replace(CLOCK, '') : row);
    } else if (MARKED.test(row) || LABEL.test(row) || isProse(row, filled, index) || (soft[index] && (soft[index - 1] || soft[index + 1] || near(index, isHard)))) start(null);
    else current.rows.push(row);
  }
  return blocks;
}

/** '가사' 아래의 글이 구분선 뒤에도 이어지면 붙인다. 번역이나 인사말이면 붙이지 않는다. */
function joinParts(blocks: Block[]): Block[] {
  const joined: Block[] = [];
  for (const block of blocks) {
    const last = joined.at(-1);
    const rows = block.rows.filter(Boolean);
    const continues =
      last?.heading === 'lyrics' && block.afterLine && rows.length > 2 && !rows.some((row) => TALK.test(row)) &&
      scriptOf(rows.join(' ')) === scriptOf(last.rows.join(' '));
    if (continues) last.rows.push('', ...block.rows);
    else joined.push(block);
  }
  return joined;
}

/**
 * 유튜브 영상 설명란에서 가사를 찾는다. 가사로 볼 만한 글이 없으면 null.
 * '가사' 제목 아래의 글을 먼저 고르고, 없으면 링크·크레딧·소개글 사이에서 짧은 줄이 길게 이어진 곳을 고른다.
 */
export function descriptionLyrics(description: string): string | null {
  const found = joinParts(splitBlocks(description.split(/\r?\n/).map(tidyRow))).flatMap(({ heading, rows }) => {
    if (heading === 'other') return [];
    const labeled = heading === 'lyrics';
    while (labeled && rows.length && (!rows.at(-1) || TALK.test(rows.at(-1)!) || MARKED.test(rows.at(-1)!))) rows.pop();
    const stanzas = labeled ? stanzasOf(rows) : trim(stanzasOf(rows));
    const all = stanzas.flatMap((stanza) => stanza.rows);
    const count = labeled ? all.length : all.filter(isTelling).length;
    if (count < (labeled ? MIN_LABELED : MIN_UNLABELED)) return [];
    const distinct = [...new Set(all)];
    if (!labeled && distinct.filter((row) => [POLITE, LISTED, TALK].some((pattern) => pattern.test(row))).length * 4 > distinct.length) return [];
    return [{ labeled, count, text: stanzas.map((stanza) => stanza.rows.join('\n')).join('\n\n') }];
  });
  const plain = found.filter((block) => !block.labeled);
  const longest = Math.max(0, ...plain.map((block) => block.count));
  const labeled = found.find((block) => block.labeled);
  // 크레딧에 홀로 적힌 'Lyrics'도 있으므로, 훨씬 긴 글이 따로 있으면 그쪽이 가사다.
  if (labeled && labeled.count * 2 > longest) return labeled.text;
  // 원문 뒤에 번역을 이어 적는 설명란이 많아, 길이가 비슷하면 앞의 글을 고른다.
  return plain.find((block) => block.count >= longest * 0.7)?.text ?? null;
}
