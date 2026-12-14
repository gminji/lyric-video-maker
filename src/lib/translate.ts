import { languageOf, type SongLanguages, type ViewerLanguage } from './language.ts';
import { readStored, writeStored } from './storage.ts';

const MAX_QUERY_BYTES = 480;
const TIMEOUT_MS = 20_000;
const CODES: Record<string, string> = { zh: 'zh-CN' };
const code = (language: string) => CODES[language] ?? language;

export class QuotaError extends Error {}

type Job = { language: string; texts: string[] };
type MyMemoryReply = { responseData: { translatedText: string | null }; responseStatus: number | string; responseDetails: string; quotaFinished: boolean | null };

const bytes = (text: string) => new TextEncoder().encode(text).length;

/** 앞뒤 문맥이 살도록 이웃한 줄을 한 번에 묶되, API의 요청 크기 제한을 넘지 않게 나눈다. */
export function chunk(texts: string[], limit = MAX_QUERY_BYTES): string[][] {
  const chunks: string[][] = [];
  let size = 0;
  for (const text of texts) {
    const added = bytes(text) + 1;
    if (!chunks.length || size + added > limit) {
      chunks.push([]);
      size = 0;
    }
    chunks.at(-1)!.push(text);
    size += added;
  }
  return chunks;
}

function decodeEntities(text: string): string {
  const named: Record<string, string> = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' };
  return text.replace(/&(?:#(\d+)|(quot|apos|lt|gt|amp));/g, (_, number, name) => (number ? String.fromCodePoint(Number(number)) : named[name]));
}

async function askOnline(text: string, from: string, to: string, signal: AbortSignal): Promise<string> {
  const query = new URLSearchParams({ q: text, langpair: code(from) + '|' + code(to) });
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const response = await fetch('https://api.mymemory.translated.net/get?' + query, { signal: AbortSignal.any([signal, timeout]) }).catch((cause) => {
    throw timeout.aborted ? new Error('번역 서버의 응답이 너무 늦습니다.', { cause }) : new Error('번역 서버에 연결하지 못했습니다.', { cause });
  });
  if (response.status === 429) throw new QuotaError('오늘 쓸 수 있는 무료 번역을 다 썼습니다.');
  if (!response.ok) throw new Error('번역 서버 응답 오류 ' + response.status);
  const reply = (await response.json()) as MyMemoryReply;
  if (Number(reply.responseStatus) === 429 || reply.quotaFinished) throw new QuotaError('오늘 쓸 수 있는 무료 번역을 다 썼습니다.');
  if (Number(reply.responseStatus) !== 200 || !reply.responseData.translatedText) throw new Error('번역 서버 오류: ' + reply.responseDetails);
  return decodeEntities(reply.responseData.translatedText);
}

async function translateOnline(texts: string[], from: string, to: string, signal: AbortSignal, onLines: (found: [string, string][]) => void) {
  for (const group of chunk(texts)) {
    const rows = (await askOnline(group.join('\n'), from, to, signal)).split('\n').map((row) => row.trim());
    if (rows.length === group.length) {
      onLines(group.map((text, index) => [text, rows[index]]));
      continue;
    }
    // 줄 수가 달라지면 어느 줄의 번역인지 알 수 없으므로 한 줄씩 다시 묻는다.
    for (const text of group) onLines([[text, (await askOnline(text, from, to, signal)).replace(/\s+/g, ' ').trim()]]);
  }
}

const cacheKey = (text: string, viewer: ViewerLanguage) => 'gasaji:translation:' + viewer + ':' + text;
/** 같은 노래를 다시 열 때 무료 한도를 쓰지 않도록, 번역한 줄을 이 브라우저에 남긴다. */
export const recallTranslation = (text: string, viewer: ViewerLanguage) => readStored(cacheKey(text, viewer));
export const rememberTranslation = (text: string, viewer: ViewerLanguage, translation: string) => writeStored(cacheKey(text, viewer), translation);

/** 번역이 필요한 줄을 언어별로 묶는다. */
function plan(texts: string[], song: SongLanguages, viewer: ViewerLanguage): Job[] {
  const jobs = new Map<string, string[]>();
  for (const text of new Set(texts)) {
    const language = languageOf(text, song);
    if (!language || language === viewer) continue;
    jobs.set(language, [...(jobs.get(language) ?? []), text]);
  }
  return [...jobs].map(([language, items]) => ({ language, texts: items }));
}

// 브라우저 내장 번역(Chrome 138+, Edge 148+). 아직 TypeScript 기본 타입에 없다.
type BrowserTranslator = { translate: (text: string) => Promise<string>; destroy: () => void };
type BrowserTranslatorFactory = {
  availability: (pair: { sourceLanguage: string; targetLanguage: string }) => Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>;
  create: (options: { sourceLanguage: string; targetLanguage: string; signal: AbortSignal }) => Promise<BrowserTranslator>;
};
const browserFactory = () => (globalThis as { Translator?: BrowserTranslatorFactory }).Translator;
export const hasBrowserTranslator = () => browserFactory() !== undefined;

async function translateInBrowser(texts: string[], from: string, to: string, signal: AbortSignal, onLines: (found: [string, string][]) => void) {
  const pair = { sourceLanguage: from, targetLanguage: to };
  const factory = browserFactory()!;
  if ((await factory.availability(pair)) === 'unavailable') throw new Error('이 브라우저의 번역기는 이 언어를 지원하지 않습니다.');
  const translator = await factory.create({ ...pair, signal });
  try {
    for (const text of texts) {
      signal.throwIfAborted();
      onLines([[text, (await translator.translate(text)).trim()]]);
    }
  } finally {
    translator.destroy();
  }
}

export type TranslateEngine = 'online' | 'browser';

/** 번역한 줄이 나올 때마다 onLines로 넘긴다. 중간에 실패해도 그때까지의 결과는 남는다. */
export async function translateLines(
  texts: string[],
  song: SongLanguages,
  viewer: ViewerLanguage,
  engine: TranslateEngine,
  signal: AbortSignal,
  onLines: (found: [string, string][]) => void,
): Promise<void> {
  const translate = engine === 'browser' ? translateInBrowser : translateOnline;
  for (const job of plan(texts, song, viewer)) await translate(job.texts, job.language, viewer, signal, onLines);
}
