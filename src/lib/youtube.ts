import { captionLines, type CaptionTracks, type Json3 } from './captions.ts';
import type { LyricLine } from './lrc.ts';
import type { SourceMeta } from './title.ts';

export type YoutubeStatus = { enabled: boolean; reason?: string };

/** `--mode pages`로 빌드한 GitHub Pages용 화면. 서버가 없어 유튜브 주소를 받을 수 없다. */
export const UPLOAD_ONLY = import.meta.env.MODE === 'pages';

/** 서버 없이 정적 파일만 올린 경우에는 JSON이 아닌 응답이 오므로 업로드 전용으로 동작한다. */
export async function fetchYoutubeStatus(): Promise<YoutubeStatus> {
  const response = await fetch('api/config');
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    return { enabled: false, reason: '이 사이트에서는 파일 업로드만 지원합니다.' };
  }
  return ((await response.json()) as { youtube: YoutubeStatus }).youtube;
}

async function post(path: string, body: unknown, signal: AbortSignal): Promise<Response> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const { error } = (await response.json()) as { error: string };
    throw new Error(error);
  }
  return response;
}

export type YoutubeMeta = SourceMeta & { captions?: CaptionTracks };

export async function fetchYoutubeAudio(url: string, signal: AbortSignal): Promise<{ blob: Blob; meta: YoutubeMeta }> {
  const response = await post('api/youtube', { url }, signal);
  const meta = JSON.parse(decodeURIComponent(response.headers.get('x-track-meta')!)) as YoutubeMeta;
  return { blob: await response.blob(), meta };
}

/** 영상에 달린 자막 하나를 가사 줄로 가져온다. */
export async function fetchCaption(url: string, language: string, signal: AbortSignal): Promise<LyricLine[]> {
  const response = await post('api/captions', { url, language }, signal);
  const lines = captionLines((await response.json()) as Json3);
  if (!lines.length) throw new Error('자막에 가사로 쓸 글이 없습니다.');
  return lines;
}
