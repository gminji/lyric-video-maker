import { addFinal, compose } from './hangul.ts';

const ONSETS: Record<string, string> = {
  B: 'ㅂ', CH: 'ㅊ', D: 'ㄷ', DH: 'ㄷ', F: 'ㅍ', G: 'ㄱ', HH: 'ㅎ', JH: 'ㅈ', K: 'ㅋ', L: 'ㄹ', M: 'ㅁ', N: 'ㄴ', P: 'ㅍ',
  R: 'ㄹ', S: 'ㅅ', SH: 'ㅅ', T: 'ㅌ', TH: 'ㅅ', V: 'ㅂ', Z: 'ㅈ', ZH: 'ㅈ',
};
// [첫 홀소리, 이어지는 소리]
const VOWELS: Record<string, [string, string?]> = {
  AA: ['ㅏ'], AE: ['ㅐ'], AH: ['ㅓ'], AO: ['ㅗ'], AW: ['ㅏ', '우'], AY: ['ㅏ', '이'], EH: ['ㅔ'], ER: ['ㅓ'], EY: ['ㅔ', '이'],
  IH: ['ㅣ'], IY: ['ㅣ'], OW: ['ㅗ'], OY: ['ㅗ', '이'], UH: ['ㅜ'], UW: ['ㅜ'],
};
const AFTER_W: Record<string, string> = { ㅏ: 'ㅘ', ㅐ: 'ㅙ', ㅓ: 'ㅝ', ㅗ: 'ㅝ', ㅔ: 'ㅞ', ㅣ: 'ㅟ', ㅜ: 'ㅜ' };
const AFTER_Y: Record<string, string> = { ㅏ: 'ㅑ', ㅐ: 'ㅒ', ㅓ: 'ㅕ', ㅗ: 'ㅛ', ㅔ: 'ㅖ', ㅣ: 'ㅣ', ㅜ: 'ㅠ' };
const ALONE: Record<string, string> = {
  B: '브', CH: '치', D: '드', DH: '드', F: '프', G: '그', HH: '흐', JH: '지', K: '크', L: '을', M: '음', N: '은', NG: '응', P: '프',
  R: '르', S: '스', SH: '시', T: '트', TH: '스', V: '브', Z: '즈', ZH: '지',
};
const SHORT = new Set(['AA', 'AE', 'AH', 'EH', 'IH', 'UH']);
const STOPS: Record<string, string> = { P: 'ㅂ', T: 'ㅅ', K: 'ㄱ' };
const NASALS: Record<string, string> = { M: 'ㅁ', N: 'ㄴ', NG: 'ㅇ' };

/** CMU 발음 기호("HH AH0 L OW1")를 한글로 옮긴다. */
export function arpabetToHangul(pronunciation: string): string {
  const sounds = pronunciation.split(' ').map((sound) => sound.replace(/\d/, ''));
  const isVowel = (index: number) => sounds[index] in VOWELS;
  let out = '';
  for (let i = 0; i < sounds.length; i++) {
    const sound = sounds[i];
    const next = sounds[i + 1];

    // 닿소리(+반홀소리)+홀소리 한 덩어리
    let vowelAt = -1;
    let glide = '';
    if (isVowel(i)) vowelAt = i;
    else if (sound === 'W' || sound === 'Y') {
      glide = sound;
      if (next && isVowel(i + 1)) vowelAt = i + 1;
    } else if (sound !== 'NG') {
      if (next && isVowel(i + 1)) vowelAt = i + 1;
      else if ((next === 'W' || next === 'Y') && sounds[i + 2] && isVowel(i + 2)) [vowelAt, glide] = [i + 2, next];
    }
    if (vowelAt >= 0) {
      const [first, second] = VOWELS[sounds[vowelAt]];
      let medial = glide === 'W' ? AFTER_W[first] : glide === 'Y' ? AFTER_Y[first] : first;
      if (sound === 'SH' && !glide) medial = AFTER_Y[medial] ?? medial;
      // ER 뒤에 홀소리가 오면 R 소리가 이어진다(every 에버리).
      const bare = sounds[i - 1] === 'ER' ? 'ㄹ' : 'ㅇ';
      const initial = vowelAt === i ? bare : sound === 'W' || sound === 'Y' ? 'ㅇ' : ONSETS[sound];
      // 홀소리나 다른 닿소리 뒤의 L은 앞 글자에도 ㄹ 받침으로 이어진다(hello 헬로, blue 블루).
      if (sound === 'L' && out) out = addFinal(out, 'ㄹ') ?? out;
      out += compose(initial, medial) + (second ?? '');
      if (sounds[vowelAt] === 'OW' && vowelAt === sounds.length - 1) out += '우';
      i = vowelAt;
      continue;
    }

    // 홀소리가 뒤따르지 않는 닿소리
    const previous = sounds[i - 1];
    if (sound === 'R' && previous && isVowel(i - 1)) continue;
    if ((sound === 'T' && next === 'S') || (sound === 'D' && next === 'Z')) {
      out += sound === 'T' ? '츠' : '즈';
      i++;
      continue;
    }
    const final =
      NASALS[sound] ??
      (sound === 'L' ? 'ㄹ' : SHORT.has(previous) && next !== 'L' && next !== 'R' ? STOPS[sound] : undefined);
    out = (final && out && addFinal(out, final)) || out + ALONE[sound];
  }
  return out;
}

export type EnglishDictionary = Record<string, string>;

function lookUp(dictionary: EnglishDictionary, word: string): string | undefined {
  const plain = word.toLowerCase().replace(/[’‘]/g, "'");
  return (
    (plain.endsWith("in'") ? dictionary[plain.slice(0, -1) + 'g'] : undefined) ??
    dictionary[plain] ??
    dictionary[plain.replace(/^'|'$/g, '')]
  );
}

/** 사전에 없는 낱말(의성어, 이름)은 원래 철자로 둔다. */
export function readEnglish(dictionary: EnglishDictionary, text: string): string {
  return text.replace(/['’‘]?[A-Za-z]+(?:['’][A-Za-z]+)*['’]?/g, (word) => {
    const pronunciation = lookUp(dictionary, word);
    return pronunciation ? arpabetToHangul(pronunciation) : word;
  });
}
