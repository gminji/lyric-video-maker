import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { extractAudio, extractCaption, findYtDlp, isCaptionCode, parseVideoId, UserError } from './youtube.ts';

const MAX_PARALLEL = 2;
const PER_HOUR = 20;
const SEND_TIMEOUT_MS = 2 * 60 * 1000;

export type ApiOptions = {
  /** 유튜브 추출을 켤지. 외부에 공개하는 서버에서는 기본으로 끈다. */
  youtube: boolean;
  trustProxy?: boolean;
  /** 시험할 때 유튜브 대신 쓸 것 */
  extract?: typeof extractAudio;
};

function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<{ url?: unknown; language?: unknown }> {
  // JSON 형식만 받으면 다른 사이트가 사용자의 브라우저로 몰래 요청할 수 없다.
  if (!request.headers['content-type']?.startsWith('application/json')) throw new UserError(415, '잘못된 요청 형식입니다.');
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 4096) throw new UserError(413, '요청이 너무 큽니다.');
  }
  try {
    return (JSON.parse(body) ?? {}) as { url?: unknown; language?: unknown };
  } catch (cause) {
    throw new UserError(400, '잘못된 요청 형식입니다.', { cause });
  }
}

/** 요청 제한을 셀 단위. IPv6는 한 사람이 주소를 바꿔 가며 쓸 수 있어 앞 64비트로 묶는다. */
export function clientKey(address: string): string {
  const v4 = address.match(/(?:^|:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) return v4[1];
  if (!address.includes(':')) return address;
  const [head, tail = ''] = address.split('%')[0].split('::');
  const left = head.split(':').filter(Boolean);
  const right = tail.split(':').filter(Boolean);
  return [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right].slice(0, 4).join(':');
}

export function createApi(options: ApiOptions) {
  let running = 0;
  const history = new Map<string, number[]>();

  function status(): { enabled: boolean; reason?: string } {
    if (!options.youtube) return { enabled: false, reason: '이 사이트에서는 파일 업로드만 지원합니다.' };
    if (!findYtDlp()) return { enabled: false, reason: '유튜브 추출 도구(yt-dlp)가 없어 파일 업로드만 됩니다.' };
    return { enabled: true };
  }

  /** 자막은 노래마다 한 번 더 요청하므로 음원과 따로 센다. */
  function checkRate(request: IncomingMessage, kind: 'audio' | 'captions') {
    const forwarded = options.trustProxy ? String(request.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim() : '';
    const address = kind + ' ' + clientKey(forwarded || request.socket.remoteAddress || 'unknown');
    const since = Date.now() - 60 * 60 * 1000;
    for (const [key, times] of history) if (times.at(-1)! < since) history.delete(key);
    const recent = (history.get(address) ?? []).filter((time) => time > since);
    if (recent.length >= PER_HOUR) throw new UserError(429, '한 시간에 20번까지 가져올 수 있습니다. 잠시 뒤 다시 시도해 주세요.');
    history.set(address, [...recent, Date.now()]);
  }

  async function handleYoutube(request: IncomingMessage, response: ServerResponse, kind: 'audio' | 'captions') {
    const current = status();
    if (!current.enabled) throw new UserError(403, current.reason!);
    const { url, language } = await readJson(request);
    const videoId = typeof url === 'string' ? parseVideoId(url) : null;
    if (!videoId) throw new UserError(400, '유튜브 영상 주소가 아닙니다. 주소창의 주소를 그대로 붙여넣어 주세요.');
    if (kind === 'captions' && !isCaptionCode(language)) throw new UserError(400, '잘못된 자막 언어입니다.');
    if (running >= MAX_PARALLEL) throw new UserError(503, '다른 요청을 처리하고 있습니다. 잠시 뒤 다시 시도해 주세요.');
    checkRate(request, kind);

    const gone = new AbortController();
    response.on('close', () => gone.abort());
    running++;
    try {
      if (kind === 'captions') {
        const body = await extractCaption(findYtDlp()!, videoId, language as string, gone.signal);
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        response.end(body);
        return;
      }
      const audio = await (options.extract ?? extractAudio)(findYtDlp()!, videoId, gone.signal);
      try {
        // 설명란까지 담은 곡 정보는 응답 머리에 넣기에는 커서, 소리 앞에 붙이고 그 길이만 알린다.
        const meta = Buffer.from(JSON.stringify(audio.meta));
        response.writeHead(200, {
          'content-type': audio.mime,
          'content-length': meta.length + (await stat(audio.file)).size,
          'cache-control': 'no-store',
          'x-meta-bytes': meta.length,
        });
        response.write(meta);
        await pipeline(createReadStream(audio.file), response, { signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
      } finally {
        await audio.dispose();
      }
    } finally {
      running--;
    }
  }

  return async function api(request: IncomingMessage, response: ServerResponse, next: () => void) {
    const pathname = request.url?.split('?')[0] ?? '/';
    try {
      if (!pathname.startsWith('/api/')) return next();
      if (pathname === '/api/config' && request.method === 'GET') return sendJson(response, 200, { youtube: status() });
      if (pathname === '/api/youtube' && request.method === 'POST') return await handleYoutube(request, response, 'audio');
      if (pathname === '/api/captions' && request.method === 'POST') return await handleYoutube(request, response, 'captions');
      sendJson(response, 404, { error: '없는 주소입니다.' });
    } catch (error) {
      if (response.destroyed) return; // 사용자가 취소하고 떠난 요청
      if (!(error instanceof UserError)) console.error(error);
      if (response.headersSent) return response.destroy();
      const known = error instanceof UserError ? error : new UserError(500, '서버 오류가 발생했습니다.');
      sendJson(response, known.status, { error: known.message });
    }
  };
}
