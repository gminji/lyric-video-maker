import { addFinal, compose } from './hangul.ts';

const INITIALS: [string, string][] = [
  ['zh', 'ㅈ'], ['ch', 'ㅊ'], ['sh', 'ㅅ'], ['b', 'ㅂ'], ['p', 'ㅍ'], ['m', 'ㅁ'], ['f', 'ㅍ'], ['d', 'ㄷ'], ['t', 'ㅌ'], ['n', 'ㄴ'],
  ['l', 'ㄹ'], ['g', 'ㄱ'], ['k', 'ㅋ'], ['h', 'ㅎ'], ['j', 'ㅈ'], ['q', 'ㅊ'], ['x', 'ㅅ'], ['r', 'ㄹ'], ['z', 'ㅉ'], ['c', 'ㅊ'], ['s', 'ㅆ'],
];
// 외래어 표기법의 중국어 표기: [홀소리, 이어지는 소리 또는 받침]
const FINALS: Record<string, [string, string?]> = {
  a: ['ㅏ'], o: ['ㅗ'], e: ['ㅓ'], ai: ['ㅏ', '이'], ei: ['ㅔ', '이'], ao: ['ㅏ', '오'], ou: ['ㅓ', '우'], an: ['ㅏ', 'ㄴ'], en: ['ㅓ', 'ㄴ'],
  ang: ['ㅏ', 'ㅇ'], eng: ['ㅓ', 'ㅇ'], er: ['ㅓ', 'ㄹ'], i: ['ㅣ'], ia: ['ㅑ'], ie: ['ㅖ'], iao: ['ㅑ', '오'], iu: ['ㅠ'], ian: ['ㅖ', 'ㄴ'],
  in: ['ㅣ', 'ㄴ'], iang: ['ㅑ', 'ㅇ'], ing: ['ㅣ', 'ㅇ'], iong: ['ㅠ', 'ㅇ'], ong: ['ㅜ', 'ㅇ'], u: ['ㅜ'], ua: ['ㅘ'], uo: ['ㅝ'],
  uai: ['ㅘ', '이'], ui: ['ㅜ', '이'], uan: ['ㅘ', 'ㄴ'], un: ['ㅜ', 'ㄴ'], uang: ['ㅘ', 'ㅇ'], v: ['ㅟ'], ve: ['ㅞ'], van: ['ㅟ', '안'], vn: ['ㅟ', 'ㄴ'],
};
const WHOLE: Record<string, string> = {
  zhi: '즈', chi: '츠', shi: '스', ri: '르', zi: '쯔', ci: '츠', si: '쓰', yi: '이', ya: '야', ye: '예', yao: '야오', you: '유', yan: '옌', yin: '인',
  yang: '양', ying: '잉', yong: '융', yu: '위', yue: '웨', yuan: '위안', yun: '윈', wu: '우', wa: '와', wo: '워', wai: '와이', wei: '웨이',
  wan: '완', wen: '원', wang: '왕', weng: '웡', yo: '요', m: '음', n: '은', ng: '응',
};
const PLAIN: Record<string, string> = { ㅑ: 'ㅏ', ㅖ: 'ㅔ', ㅠ: 'ㅜ' };

/** 성조 없는 병음 한 음절을 한글로 옮긴다. */
export function pinyinToHangul(syllable: string): string {
  const text = syllable.toLowerCase().replace(/ü/g, 'v');
  if (WHOLE[text]) return WHOLE[text];
  const [letters, initial] = INITIALS.find(([candidate]) => text.startsWith(candidate)) ?? ['', 'ㅇ'];
  const rest = text.slice(letters.length);
  const final = FINALS[/^[jqx]$/.test(letters) ? rest.replace(/^u/, 'v') : rest];
  if (!final) return syllable;
  const [medial, tail] = final;
  // ㅈ, ㅊ 뒤에서는 ㅑ, ㅖ, ㅠ를 홑홀소리로 적는다(jia 자).
  const syllableText = compose(initial, /[ㅈㅊ]/.test(initial) ? (PLAIN[medial] ?? medial) : medial);
  if (!tail) return syllableText;
  return /[ㄱ-ㅎ]/.test(tail) ? addFinal(syllableText, tail)! : syllableText + tail;
}
