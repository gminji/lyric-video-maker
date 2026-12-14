import type { SongLanguages, ViewerLanguage } from '../language.ts';
import { canRead, languageOf } from '../language.ts';
import type { EnglishDictionary } from './english.ts';
import type { JapaneseTokenizer } from './japanese.ts';

type Script = 'hangul' | 'latin';
type Reader = (text: string, script: Script) => string;

const dictionaryFiles = import.meta.glob<string>('/node_modules/@patdx/kuromoji/dict/*.dat.gz', { query: '?url', import: 'default' });

async function loadDictionaryFile(name: string): Promise<ArrayBufferLike> {
  const url = await dictionaryFiles['/node_modules/@patdx/kuromoji/dict/' + name]();
  const response = await fetch(url);
  if (!response.ok) throw new Error('일본어 사전을 받지 못했습니다 (' + response.status + ').');
  const bytes = new Uint8Array(await response.arrayBuffer());
  // 호스팅에 따라 브라우저가 이미 압축을 푼 상태로 넘겨주기도 한다.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.buffer;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/** 한 번 성공한 준비 작업은 다시 하지 않고, 실패하면 다음에 다시 시도한다. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () =>
    (pending ??= load().catch((error) => {
      pending = null;
      throw error;
    }));
}

const englishDictionary = once<EnglishDictionary>(async () => (await import('cmu-pronouncing-dictionary')).dictionary);
const japaneseTokenizer = once<JapaneseTokenizer>(async () => {
  const { TokenizerBuilder } = await import('@patdx/kuromoji');
  return new TokenizerBuilder({ loader: { loadArrayBuffer: loadDictionaryFile } }).build();
});

async function readerFor(language: string): Promise<Reader> {
  if (language === 'ja') {
    const [{ readJapanese }, tokenizer] = await Promise.all([import('./japanese.ts'), japaneseTokenizer()]);
    return (text, script) => readJapanese(tokenizer, text, script);
  }
  if (language === 'zh') {
    const [{ pinyinToHangul }, { pinyin }] = await Promise.all([import('./chinese.ts'), import('pinyin-pro')]);
    return (text, script) =>
      script === 'latin'
        ? pinyin(text, { nonZh: 'consecutive' })
        : pinyin(text, { toneType: 'none', type: 'array', nonZh: 'consecutive' }).map(pinyinToHangul).join(' ').replace(/\s+/g, ' ');
  }
  if (language === 'ko') {
    const { romanize } = await import('es-hangul');
    return (text) => text.replace(/[가-힣]+/g, (word) => romanize(word));
  }
  const [{ readEnglish }, dictionary] = await Promise.all([import('./english.ts'), englishDictionary()]);
  return (text, script) => (script === 'hangul' ? readEnglish(dictionary, text) : text);
}

/** 줄마다 발음을 적는다. 발음이 필요 없는 줄은 결과에 넣지 않는다. */
export async function readLines(texts: string[], song: SongLanguages, viewer: ViewerLanguage): Promise<Map<string, string>> {
  const script: Script = viewer === 'ko' ? 'hangul' : 'latin';
  const readers = new Map<string, Reader>();
  const result = new Map<string, string>();
  for (const text of texts) {
    const language = languageOf(text, song);
    if (!language || !canRead(language, viewer)) continue;
    if (!readers.has(language)) readers.set(language, await readerFor(language));
    let reading = readers.get(language)!(text, script);
    // 일본어·중국어 줄에 섞인 영어도 한글로 이어 적는다.
    if (script === 'hangul' && language !== 'en' && /[A-Za-z]{2}/.test(reading) && song.latin === 'en') {
      if (!readers.has('en')) readers.set('en', await readerFor('en'));
      reading = readers.get('en')!(reading, script);
    }
    if (reading && reading !== text) result.set(text, reading);
  }
  return result;
}
