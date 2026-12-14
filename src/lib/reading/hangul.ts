const INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const MEDIALS = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const FINALS = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];

export function compose(initial: string, medial: string, final = ''): string {
  return String.fromCharCode(0xac00 + (INITIALS.indexOf(initial) * 21 + MEDIALS.indexOf(medial)) * 28 + FINALS.indexOf(final));
}

/** 마지막 글자에 받침이 없는 한글이면 받침을 붙인다. 붙일 수 없으면 null. */
export function addFinal(text: string, final: string): string | null {
  const code = text.charCodeAt(text.length - 1) - 0xac00;
  if (!(code >= 0 && code < 11172) || code % 28 !== 0) return null;
  return text.slice(0, -1) + String.fromCharCode(0xac00 + code + FINALS.indexOf(final));
}

/** 마지막 글자의 홀소리. 긴소리(ー)를 이어 적을 때 쓴다. */
export function lastMedial(text: string): string | null {
  const code = text.charCodeAt(text.length - 1) - 0xac00;
  return code >= 0 && code < 11172 ? MEDIALS[Math.floor((code % 588) / 28)] : null;
}
