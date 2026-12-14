import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LoadedAudio } from '../lib/audio.ts';
import { captionLabel, type CaptionTracks } from '../lib/captions.ts';
import { exportVideo, type ExportProgress } from '../lib/export.ts';
import { parseLrc, type LyricLine } from '../lib/lrc.ts';
import type { LyricsCandidate } from '../lib/match.ts';
import { DEFAULT_PALETTE, extractPalette, type Palette } from '../lib/palette.ts';
import { buildScene, type FontKey, type Scene, type Side } from '../lib/render.ts';
import { lookupSong, type SongLookup } from '../lib/sources.ts';
import type { SongGuess } from '../lib/title.ts';
import { fetchCaption } from '../lib/youtube.ts';
import { Look } from './Look.tsx';
import { Sheet } from './Sheet.tsx';
import { Stage } from './Stage.tsx';
import { useAnnotations } from './useAnnotations.ts';

export type Project = {
  key: number;
  audio: LoadedAudio;
  guess: SongGuess;
  found: SongLookup;
  /** 유튜브 영상에 달린 자막의 목록 */
  captions: (CaptionTracks & { url: string }) | null;
  /** 맞는 가사가 없어 대신 넣은 자막 */
  caption: { code: string; lines: LyricLine[] } | null;
  notice: string | null;
};

type Props = { project: Project; onPalette: (palette: Palette) => void; onReset: () => void };
type Job = { progress: ExportProgress; controller: AbortController };
type Result = { url: string; name: string; megabytes: number };

const SIZES = { '1080': [1920, 1080], '720': [1280, 720] } as const;

async function loadCover(url: string, signal: AbortSignal): Promise<ImageBitmap> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('표지 응답 오류 ' + response.status);
  return createImageBitmap(await response.blob());
}

function download(result: Result) {
  const link = document.createElement('a');
  link.href = result.url;
  link.download = result.name;
  link.click();
}

const linesOf = (candidate: LyricsCandidate | null): LyricLine[] => (candidate ? parseLrc(candidate.lrc) : []);

export function Editor({ project, onPalette, onReset }: Props) {
  const { audio, guess, captions } = project;
  const [found, setFound] = useState(project.found);
  const [artist, setArtist] = useState(guess.artist || (project.found.track?.artist ?? ''));
  const [title, setTitle] = useState(guess.title);
  /** 고른 가사. 숫자는 검색한 가사, 문자는 유튜브 자막의 언어 코드 */
  const [lyricId, setLyricId] = useState<number | string | null>(project.found.lyric?.id ?? project.caption?.code ?? null);
  const [lines, setLines] = useState(() => project.caption?.lines ?? linesOf(project.found.lyric));
  const [offset, setOffset] = useState(0);
  const [coverUrl, setCoverUrl] = useState<string | null>(project.found.track?.cover ?? null);
  const [uploads, setUploads] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<{ url: string; bitmap: ImageBitmap } | null>(null);
  const cover = loaded?.bitmap ?? null;
  const [side, setSide] = useState<Side>('left');
  const [font, setFont] = useState<FontKey>('gothic');
  const [size, setSize] = useState<keyof typeof SIZES>('1080');
  const [scene, setScene] = useState<Scene | null>(null);
  const [active, setActive] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState<string | null>(project.notice);
  const [job, setJob] = useState<Job | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const player = useRef<HTMLAudioElement>(null);
  const notes = useAnnotations(lines);
  const latestLines = useRef(lines);
  latestLines.current = lines;
  const uploadUrls = useRef<string[]>([]);
  useEffect(() => () => uploadUrls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  useEffect(() => {
    if (!coverUrl) {
      setLoaded(null);
      onPalette(DEFAULT_PALETTE);
      return;
    }
    const controller = new AbortController();
    loadCover(coverUrl, controller.signal).then(
      (bitmap) => {
        if (controller.signal.aborted) return bitmap.close();
        setLoaded({ url: coverUrl, bitmap });
        onPalette(extractPalette(bitmap));
      },
      (cause) => {
        if (controller.signal.aborted) return;
        console.error(cause);
        setCoverUrl(null);
        setNotice('표지 이미지를 불러오지 못했습니다. 다른 표지를 고르거나 직접 올려 주세요.');
      },
    );
    return () => controller.abort();
  }, [coverUrl, onPalette]);

  const input = useMemo(
    () => ({ lines: notes.lines, duration: audio.duration, title, artist, side, font, cover }),
    [notes.lines, audio, title, artist, side, font, cover],
  );

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      buildScene(input, 1280, 720).then(
        (next) => {
          if (!stale) setScene(next);
        },
        (cause) => {
          if (stale) return;
          console.error(cause);
          setNotice('글꼴을 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.');
        },
      );
    }, 60);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [input]);

  // 내용이 바뀌면 이미 만든 영상은 더 이상 화면과 같지 않다.
  useEffect(() => setResult(null), [input, offset, size]);
  useEffect(() => () => void (result && URL.revokeObjectURL(result.url)), [result]);

  const running = useRef<AbortController | null>(null);
  const captionRequest = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      running.current?.abort();
      captionRequest.current?.abort();
    },
    [],
  );

  const seek = useCallback((time: number) => {
    player.current!.currentTime = Math.min(Math.max(0, time), audio.duration);
  }, [audio]);

  function applyLyric(id: number | string, next: LyricLine[]) {
    setLyricId(id);
    setLines(next);
    setOffset(0);
  }

  async function chooseLyric(value: string) {
    const candidate = found.lyrics.find((item) => String(item.id) === value);
    if (candidate) return applyLyric(candidate.id, linesOf(candidate));
    const before = lines;
    const controller = new AbortController();
    captionRequest.current = controller;
    setSearching(true);
    setNotice('유튜브 자막을 불러오고 있습니다.');
    try {
      const next = await fetchCaption(captions!.url, value, controller.signal);
      // 불러오는 사이에 가사를 고쳤다면 고친 가사를 지킨다.
      if (latestLines.current === before) applyLyric(value, next);
      setNotice(null);
    } catch (cause) {
      if (controller.signal.aborted) return;
      console.error(cause);
      setNotice('유튜브 자막을 불러오지 못했습니다. ' + (cause as Error).message);
    } finally {
      setSearching(false);
    }
  }

  async function searchAgain() {
    const before = lines;
    setSearching(true);
    setNotice(null);
    try {
      const next = await lookupSong({ artist, title }, audio.duration, new AbortController().signal);
      const lyric = next.lyric ?? next.lyrics[0] ?? null;
      setFound(next);
      // 못 찾았거나 그사이 가사를 고쳤다면 쓰던 가사를 지키고 후보 목록만 바꾼다.
      const replace = lyric !== null && latestLines.current === before;
      if (replace) applyLyric(lyric.id, linesOf(lyric));
      else setLyricId((current) => (typeof current === 'string' ? current : null));
      const track = next.track ?? next.tracks[0];
      if (track) setCoverUrl(track.cover);
      setNotice(next.warnings[0] ?? (lyric ? null : '이 이름으로 시간이 있는 가사를 찾지 못했습니다.'));
    } finally {
      setSearching(false);
    }
  }

  async function makeVideo() {
    player.current!.pause();
    const controller = new AbortController();
    running.current = controller;
    setNotice(null);
    setResult(null);
    setJob({ progress: { ratio: 0, secondsLeft: null }, controller });
    try {
      const [width, height] = SIZES[size];
      const full = await buildScene(input, width, height);
      const blob = await exportVideo(full, audio.buffer, offset, (progress) => setJob({ progress, controller }), controller.signal);
      const name = [artist, title].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|]/g, '_') || '가사 영상';
      const made = { url: URL.createObjectURL(blob), name: name + '.mp4', megabytes: blob.size / 1e6 };
      setResult(made);
      download(made);
    } catch (cause) {
      if (!controller.signal.aborted) {
        console.error(cause);
        setNotice((cause as Error).message);
      }
    } finally {
      setJob(null);
    }
  }

  const covers = [...new Set([...uploads, ...found.tracks.map((track) => track.cover)])].slice(0, 10);
  const coverPending = coverUrl !== null && loaded?.url !== coverUrl;
  const percent = job ? Math.floor(job.progress.ratio * 100) : 0;

  return (
    <div className="editor">
      <header className="bar">
        <p className="wordmark">가사지</p>
        <button type="button" className="button quiet" onClick={onReset} disabled={!!job}>
          다른 노래
        </button>
        <div className="bar-end">
          {job ? (
            <>
              <p className="making" role="status">
                영상을 만드는 중 <strong>{percent}%</strong>
                {job.progress.secondsLeft !== null && <span> · 약 {Math.max(1, Math.ceil(job.progress.secondsLeft))}초 남음</span>}
              </p>
              <button type="button" className="button quiet" onClick={() => job.controller.abort()}>
                취소
              </button>
            </>
          ) : (
            <>
              {result && (
                <button type="button" className="button quiet" onClick={() => download(result)}>
                  다시 내려받기 ({result.megabytes.toFixed(0)}MB)
                </button>
              )}
              <label className="size">
                <span className="visually-hidden">화질</span>
                <select value={size} onChange={(event) => setSize(event.target.value as keyof typeof SIZES)}>
                  <option value="1080">1080p</option>
                  <option value="720">720p</option>
                </select>
              </label>
              <button type="button" className="button primary" onClick={makeVideo} disabled={!scene || searching || coverPending || notes.readingBusy || notes.translationBusy}>
                영상 만들기
              </button>
            </>
          )}
        </div>
        {job && <div className="bar-progress" style={{ transform: 'scaleX(' + job.progress.ratio + ')' }} />}
      </header>

      {/* 만드는 동안 내용을 바꾸면 화면과 결과가 달라지므로 편집을 잠근다. */}
      <div className="desk" inert={!!job}>
        <div className="desk-main">
          <Stage audio={audio} scene={scene} offset={offset} player={player} onActive={setActive} onSeek={seek} />
          <Look
            side={side}
            onSide={setSide}
            font={font}
            onFont={setFont}
            covers={covers}
            coverUrl={coverUrl}
            onCover={setCoverUrl}
            onUpload={(file) => {
              const url = URL.createObjectURL(file);
              uploadUrls.current.push(url);
              setUploads((before) => [url, ...before]);
              setCoverUrl(url);
            }}
            hasLyrics={lines.length > 0}
            notes={notes}
          />
        </div>
        <Sheet
          artist={artist}
          title={title}
          onArtist={setArtist}
          onTitle={setTitle}
          searching={searching}
          onSearch={searchAgain}
          notice={notice}
          candidates={found.lyrics}
          captions={Object.entries(captions?.names ?? {}).map(([code, name]) => ({ code, label: captionLabel(code, name) }))}
          lyricId={lyricId}
          onLyric={chooseLyric}
          duration={audio.duration}
          source={lines}
          notes={notes}
          onLines={(next) => {
            setLines(next);
            setLyricId(null);
          }}
          offset={offset}
          onOffset={setOffset}
          active={active}
          onSeek={(line) => seek(line.time + offset)}
          onAlign={(line) => setOffset(Math.round((player.current!.currentTime - line.time) * 100) / 100)}
        />
      </div>
    </div>
  );
}
