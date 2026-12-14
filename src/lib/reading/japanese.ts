import { toKatakana, toRomaji } from 'wanakana';
import { addFinal, compose, lastMedial } from './hangul.ts';

export type JapaneseToken = {
  surface_form: string;
  pos: string;
  pos_detail_1: string;
  pronunciation?: string;
  reading?: string;
};
export type JapaneseTokenizer = { tokenize: (text: string) => JapaneseToken[] };

const ROWS: [string, string][] = [
  ['アイウエオ', '아이우에오'], ['カキクケコ', '카키쿠케코'], ['ガギグゲゴ', '가기구게고'],
  ['サシスセソ', '사시스세소'], ['ザジズゼゾ', '자지즈제조'], ['タチツテト', '타치츠테토'],
  ['ダヂヅデド', '다지즈데도'], ['ナニヌネノ', '나니누네노'], ['ハヒフヘホ', '하히후헤호'],
  ['バビブベボ', '바비부베보'], ['パピプペポ', '파피푸페포'], ['マミムメモ', '마미무메모'],
  ['ヤユヨ', '야유요'], ['ラリルレロ', '라리루레로'], ['ワヰヱヲヴ', '와이에오부'],
];
const SINGLE = new Map(ROWS.flatMap(([kana, hangul]) => [...kana].map((letter, index) => [letter, hangul[index]] as const)));

const PAIRS = new Map(
  Object.entries({
    ファ: '파', フィ: '피', フェ: '페', フォ: '포', フュ: '퓨', ティ: '티', ディ: '디', トゥ: '투', ドゥ: '두', テュ: '튜', デュ: '듀',
    ウィ: '위', ウェ: '웨', ウォ: '워', シェ: '셰', ジェ: '제', チェ: '체', ツァ: '차', ツェ: '체', ツォ: '초',
    ヴァ: '바', ヴィ: '비', ヴェ: '베', ヴォ: '보', イェ: '예', クァ: '콰', クォ: '쿼', グァ: '과',
  }),
);
const GLIDE_INITIALS: Record<string, string> = {
  キ: 'ㅋ', ギ: 'ㄱ', シ: 'ㅅ', ジ: 'ㅈ', チ: 'ㅊ', ヂ: 'ㅈ', ニ: 'ㄴ', ヒ: 'ㅎ', ビ: 'ㅂ', ピ: 'ㅍ', ミ: 'ㅁ', リ: 'ㄹ',
};
const GLIDES: Record<string, string> = { ャ: 'ㅑ', ュ: 'ㅠ', ョ: 'ㅛ' };
const SMALL: Record<string, string> = { ァ: '아', ィ: '이', ゥ: '우', ェ: '에', ォ: '오', ャ: '야', ュ: '유', ョ: '요', ヮ: '와' };

/** 가타카나 발음을 한글로 옮긴다. 노래 독음 관례대로 모든 박자를 적는다(キョー → 쿄오). */
export function kanaToHangul(kana: string): string {
  let out = '';
  for (let i = 0; i < kana.length; i++) {
    const letter = kana[i];
    const pair = letter + (kana[i + 1] ?? '');
    if (PAIRS.has(pair)) {
      out += PAIRS.get(pair);
      i++;
    } else if (GLIDE_INITIALS[letter] && GLIDES[kana[i + 1]]) {
      out += compose(GLIDE_INITIALS[letter], GLIDES[kana[i + 1]]);
      i++;
    } else if (letter === 'ー') {
      const medial = lastMedial(out);
      const held = medial && { ㅑ: 'ㅏ', ㅠ: 'ㅜ', ㅛ: 'ㅗ', ㅖ: 'ㅔ', ㅘ: 'ㅏ', ㅝ: 'ㅓ', ㅞ: 'ㅔ', ㅟ: 'ㅣ' }[medial];
      if (medial) out += compose('ㅇ', held ?? medial);
    } else if (letter === 'ッ') {
      out = addFinal(out, 'ㅅ') ?? out;
    } else if (letter === 'ン') {
      const next = kana[i + 1] ?? '';
      const final = /[マミムメモバビブベボパピプペポ]/.test(next) ? 'ㅁ' : /[カキクケコガギグゲゴ]/.test(next) ? 'ㅇ' : 'ㄴ';
      out = addFinal(out, final) ?? out + compose('ㅇ', 'ㅡ', 'ㅇ');
    } else out += SINGLE.get(letter) ?? SMALL[letter] ?? letter;
  }
  return out;
}

const isKana = (text: string) => /^[ぁ-ゖァ-ヺー]+$/.test(text);

/** 조사와 어미는 앞말에 붙여 읽기 쉬운 덩어리로 묶는다. */
function joinsPrevious(token: JapaneseToken, previous: JapaneseToken | undefined): boolean {
  if (!previous || previous.pos === '記号') return false;
  if (previous.pos === '接頭詞') return true;
  return token.pos === '助詞' || token.pos === '助動詞' || token.pos_detail_1 === '非自立' || token.pos_detail_1 === '接尾';
}

// 사전이 글자대로 나눠 읽지만 노래에서는 거의 항상 이렇게 부르는 낱말
const SONG_READINGS: Record<string, string> = { 一人: 'ヒトリ', 独り: 'ヒトリ', 二人: 'フタリ', 二十歳: 'ハタチ', 身体: 'カラダ', 傍: 'ソバ', 側: 'ソバ' };

function applySongReadings(tokens: JapaneseToken[]): JapaneseToken[] {
  const out: JapaneseToken[] = [];
  for (let i = 0; i < tokens.length; i++) {
    let joined = '';
    let found = 0;
    for (let j = i; j < Math.min(i + 3, tokens.length); j++) {
      joined += tokens[j].surface_form;
      if (SONG_READINGS[joined]) found = j - i + 1;
    }
    if (!found) {
      out.push(tokens[i]);
      continue;
    }
    const surface = tokens.slice(i, i + found).map((token) => token.surface_form).join('');
    out.push({ surface_form: surface, pos: '名詞', pos_detail_1: '一般', pronunciation: SONG_READINGS[surface] });
    i += found - 1;
  }
  return out;
}

export function readJapanese(tokenizer: JapaneseTokenizer, text: string, script: 'hangul' | 'latin'): string {
  const tokens = applySongReadings(tokenizer.tokenize(text).filter((token) => token.surface_form.trim()));
  const groups: string[] = [];
  tokens.forEach((token, index) => {
    const sound = token.pronunciation && token.pronunciation !== '*' ? token.pronunciation : token.surface_form;
    const kana = isKana(sound) ? toKatakana(sound) : sound;
    if (groups.length && (joinsPrevious(token, tokens[index - 1]) || /^[、。，．！？!?,.…」』）)]+$/.test(token.surface_form))) {
      groups[groups.length - 1] += kana;
    } else groups.push(kana);
  });
  return groups.map((group) => (script === 'hangul' ? kanaToHangul(group) : toRomaji(group))).join(' ').trim();
}
