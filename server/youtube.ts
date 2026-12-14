import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { CaptionTracks } from '../src/lib/captions.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const WORK_DIR = path.join(ROOT, '.cache', 'youtube');
const MAX_SECONDS = 15 * 60;
const TIMEOUT_MS = 3 * 60 * 1000;

export class UserError extends Error {
  status: number;
  constructor(status: number, message: string, options?: ErrorOptions) {
    super(message, options);
    this.status = status;
  }
}

/** 유튜브 주소에서 영상 ID만 꺼낸다. 그 밖의 주소는 받지 않는다. */
export function parseVideoId(input: string): string | null {
  const text = input.trim();
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : 'https://' + text);
  if (!url) return null;
  const host = url.hostname.replace(/^(?:www|m|music)\./, '');
  let id: string | null | undefined;
  if (host === 'youtu.be') id = url.pathname.split('/')[1];
  else if (host === 'youtube.com') {
    const [, kind, value] = url.pathname.split('/');
    id = kind === 'watch' ? url.searchParams.get('v') : ['shorts', 'embed', 'live'].includes(kind) ? value : null;
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

export function findYtDlp(): string | null {
  if (process.env.YTDLP_PATH) return existsSync(process.env.YTDLP_PATH) ? process.env.YTDLP_PATH : null;
  const name = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  const folders = [path.join(ROOT, 'bin'), ...(process.env.PATH ?? '').split(path.delimiter)];
  return folders.map((folder) => path.join(folder, name)).find((file) => existsSync(file)) ?? null;
}

/** yt-dlp의 ERROR 줄을 사용자가 할 수 있는 일로 바꾼다. */
export function explain(stderr: string, kind: 'audio' | 'captions' = 'audio'): UserError {
  const reason = stderr.split('\n').filter((line) => line.startsWith('ERROR:')).join('\n');
  if (/confirm your age|age.restricted/i.test(reason)) return new UserError(403, '연령 제한 영상은 가져올 수 없습니다.');
  if (/not a bot|HTTP Error 429/i.test(reason)) return new UserError(502, '유튜브가 이 서버의 요청을 막았습니다. ' + (kind === 'audio' ? '음원 파일을 직접 올려 주세요.' : '잠시 뒤 다시 시도해 주세요.'));
  if (/private video|video unavailable|video is (?:unavailable|not available|no longer available)|has been removed|not available in your country/i.test(reason)) {
    return new UserError(404, '볼 수 없는 영상입니다. 비공개이거나 삭제되었거나 지역이 제한된 영상일 수 있습니다.');
  }
  if (kind === 'captions') return new UserError(502, '유튜브에서 자막을 가져오지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  return new UserError(502, '유튜브에서 소리를 가져오지 못했습니다. yt-dlp를 최신 버전으로 바꾸거나 음원 파일을 직접 올려 주세요.');
}

export type ExtractedAudio = {
  file: string;
  mime: string;
  meta: { title: string; track?: string; artist?: string; uploader?: string; description?: string; captions?: CaptionTracks };
  dispose: () => Promise<void>;
};

type VideoInfo = {
  title?: string;
  track?: string;
  artist?: string;
  channel?: string;
  uploader?: string;
  description?: string;
  language?: string | null;
  /** 올린 사람이 단 자막 */
  subtitles?: Record<string, { ext: string; name?: string }[]>;
  /** 유튜브가 만든 자막. 원래 말에는 '-orig'가 붙는다. */
  automatic_captions?: Record<string, unknown>;
};

/** 올린 사람이 직접 단 자막의 목록과, 영상에서 쓰는 말 */
export function captionsOf(info: VideoInfo): CaptionTracks | undefined {
  const tracks = Object.entries(info.subtitles ?? {}).filter(([, formats]) => formats.some(({ ext }) => ext === 'json3'));
  if (!tracks.length) return undefined;
  const heard = Object.keys(info.automatic_captions ?? {}).find((code) => code.endsWith('-orig'));
  return {
    names: Object.fromEntries(tracks.map(([code, formats]) => [code, formats[0].name ?? code])),
    spoken: info.language ?? heard?.slice(0, -'-orig'.length),
  };
}

type Run = { folder: string; stdout: string; stderr: string; files: string[]; dispose: () => Promise<void> };

/** 임시 폴더를 만들어 그 안에서 yt-dlp를 실행한다. 성공하면 다 쓴 뒤 dispose를 불러야 한다. */
async function runYtDlp(ytDlp: string, videoId: string, kind: 'audio' | 'captions', options: string[], signal: AbortSignal): Promise<Run> {
  const folder = path.join(WORK_DIR, randomUUID());
  await mkdir(folder, { recursive: true });
  // 정리에 실패해도 원래 결과나 오류를 가리지 않게 하고, 남은 폴더는 다음 시작 때 지운다.
  const dispose = () =>
    rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch((error) => console.error('[임시 폴더 정리 실패]', error));

  try {
    const args = [
      '--ignore-config',
      '--no-playlist',
      '--no-progress',
      '--no-cache-dir',
      '--js-runtimes', 'node:' + process.execPath,
      '--match-filters', 'duration <= ' + MAX_SECONDS + ' & !is_live',
      '-o', path.join(folder, 'result.%(ext)s'),
      ...options,
      '--',
      'https://www.youtube.com/watch?v=' + videoId,
    ];
    const { code, stdout, stderr } = await runProcess(ytDlp, args, folder, AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]));
    if (code !== 0) {
      console.error('[yt-dlp] code=' + code + '\n' + stderr);
      throw explain(stderr, kind);
    }
    return { folder, stdout, stderr, files: await readdir(folder), dispose };
  } catch (error) {
    await dispose();
    if (error instanceof Error && error.name === 'TimeoutError') throw new UserError(504, '유튜브 응답이 너무 늦어 중단했습니다.', { cause: error });
    throw error;
  }
}

export async function extractAudio(ytDlp: string, videoId: string, signal: AbortSignal): Promise<ExtractedAudio> {
  const options = [
    // 5.1채널은 쓸모없이 크므로 스테레오를 먼저 고른다.
    '-f', 'ba[ext=m4a][audio_channels<=2]/ba[ext=m4a]/ba',
    '--print-json',
  ];
  const { folder, stdout, stderr, files, dispose } = await runYtDlp(ytDlp, videoId, 'audio', options, signal);
  try {
    // 조건(길이, 실시간 여부)에 걸리면 yt-dlp는 아무 말 없이 정상 종료한다.
    if (!stdout.trim()) throw new UserError(422, '15분이 넘는 영상이나 실시간 방송은 지원하지 않습니다.');
    const name = files.find((entry) => /^result\.(?:m4a|mp4|webm|opus|mp3)$/.test(entry));
    if (!name) {
      console.error('[yt-dlp] 소리 파일 없음\n' + stderr);
      throw explain(stderr);
    }
    const info = JSON.parse(stdout.trim().split('\n').at(-1)!) as VideoInfo;
    return {
      file: path.join(folder, name),
      mime: /\.(?:m4a|mp4)$/.test(name) ? 'audio/mp4' : name.endsWith('.mp3') ? 'audio/mpeg' : 'audio/webm',
      meta: { title: info.title ?? '', track: info.track, artist: info.artist, uploader: info.channel ?? info.uploader, description: info.description, captions: captionsOf(info) },
      dispose,
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}

/** yt-dlp는 언어를 정규식으로 받고 all은 전부, live_chat은 실시간 채팅을 내려받으므로, 자막 코드 모양만 받는다. */
export const isCaptionCode = (value: unknown): value is string => typeof value === 'string' && /^(?!(?:all|live_chat)$)[A-Za-z][\w-]{1,40}$/.test(value);

/** 올린 사람이 단 자막 하나를 유튜브의 json3 형식 그대로 돌려준다. */
export async function extractCaption(ytDlp: string, videoId: string, language: string, signal: AbortSignal): Promise<string> {
  const options = ['--skip-download', '--write-subs', '--sub-langs', language, '--sub-format', 'json3'];
  const { folder, stderr, files, dispose } = await runYtDlp(ytDlp, videoId, 'captions', options, signal);
  try {
    const name = files.find((entry) => entry.endsWith('.json3'));
    if (!name) {
      console.error('[yt-dlp] 자막 파일 없음: ' + language + '\n' + stderr);
      throw new UserError(404, '영상에서 자막을 가져오지 못했습니다.');
    }
    return await readFile(path.join(folder, name), 'utf8');
  } finally {
    await dispose();
  }
}

/** 배포용 yt-dlp는 자식 프로세스를 따로 띄우므로, 중단할 때 그 아래까지 모두 끝낸다. */
function killTree(pid: number) {
  if (process.platform === 'win32') spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }).on('error', console.error);
  else process.kill(-pid, 'SIGKILL');
}

export function runProcess(command: string, args: string[], tempDir: string, signal: AbortSignal) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawn(command, args, {
      windowsHide: true,
      detached: process.platform !== 'win32',
      // 실행 파일이 임시 폴더에 자신을 풀기 때문에, 시스템 드라이브 대신 작업 폴더를 쓰게 한다.
      env: { ...process.env, TEMP: tempDir, TMP: tempDir, TMPDIR: tempDir, PYTHONIOENCODING: 'utf-8' },
    });
    const abort = () => child.pid && child.exitCode === null && killTree(child.pid);
    signal.addEventListener('abort', abort, { once: true });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) reject(signal.reason);
      else resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
  });
}

/** 지난 실행이 중간에 꺼지며 남긴 임시 파일을 지운다. */
export const clearWorkDir = () => rm(WORK_DIR, { recursive: true, force: true });
