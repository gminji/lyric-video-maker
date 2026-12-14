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

export async function fetchYoutubeAudio(url: string, signal: AbortSignal): Promise<{ blob: Blob; meta: SourceMeta }> {
  const response = await fetch('api/youtube', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url }),
    signal,
  });
  if (!response.ok) {
    const { error } = (await response.json()) as { error: string };
    throw new Error(error);
  }
  const meta = JSON.parse(decodeURIComponent(response.headers.get('x-track-meta')!)) as SourceMeta;
  return { blob: await response.blob(), meta };
}
