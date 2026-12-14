import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LoadedAudio } from '../lib/audio.ts';
import { captionLabel, type CaptionTracks } from '../lib/captions.ts';
import { exportVideo, type ExportProgress } from '../lib/export.ts';
import { parseLrc, type LyricLine } from '../lib/lrc.ts';
import type { LyricsCandidate, PlainLyrics } from '../lib/match.ts';
import { DEFAULT_PALETTE, extractPalette, type Palette } from '../lib/palette.ts';
import { buildScene, type FontKey, type Scene, type Side } from '../lib/render.ts';
import { lookupSong, type SongLookup } from '../lib/sources.ts';
import { nextIndex, tapPlain, tapTimed, type Tapping } from '../lib/tapping.ts';
import type { SongGuess } from '../lib/title.ts';
import { fetchCaption } from '../lib/youtube.ts';
import { Look } from './Look.tsx';
import { Sheet } from './Sheet.tsx';
import { Stage } from './Stage.tsx';
import { Tapper, type DraftState } from './Tapper.tsx';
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
  /** 유튜브 영상 설명란에서 찾은 시간 없는 가사 */
  described: string | null;
  /** 시간 없는 가사만 찾아 사용자가 시간을 맞춰야 하는 상태 */
  tapping: Tapping | null;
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

const plainValue = (item: PlainLyrics) => 'plain-' + item.id;
const DESCRIBED = 'plain-description';

const linesOf = (candidate: LyricsCandidate | null): LyricLine[] => (candidate ? parseLrc(candidate.lrc) : []);

export function Editor({ project, onPalette, onReset }: Props) {
  const { audio, guess, captions, described } = project;
  const [found, setFound] = useState(project.found);
  const [artist, setArtist] = useState(guess.artist || (project.found.track?.artist ?? ''));
  const [title, setTitle] = useState(guess.title);
  /** 고른 가사. 숫자는 검색한 가사, 문자는 유튜브 자막의 언어 코드 */
  const [lyricId, setLyricId] = useState<number | string | null>(project.found.lyric?.id ?? project.caption?.code ?? null);
  const [lines, setLines] = useState(() => project.caption?.lines ?? linesOf(project.found.lyric));
  const [offset, setOffset] = useState(0);
  const [tapping, setTapping] = useState(project.tapping);
  /** 검색해서 받은 그대로의 상태. 이것과 다르면 사용자가 손댄 것이다. */
  const [tapOrigin, setTapOrigin] = useState(project.tapping);
  const tapDirty = tapping !== null && tapping !== tapOrigin;
  /** 쓰던 가사가 아닌 다른 가사를 맞추는 중인지 */
  const [tapReplaces, setTapReplaces] = useState(false);
  /** 쓰고 있는 가사가 직접 맞추거나 고친 것인지 */
  const [handmade, setHandmade] = useState(false);
  /** 가사를 적는 글상자의 상태. 열려 있는 동안에는 검색 결과가 화면을 바꾸지 않게 한다. */
  const [draft, setDraft] = useState<DraftState>('closed');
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
  // 기다리는 사이에 사용자가 가사를 고치거나 시간을 맞추기 시작했는지 견주는 데 쓴다.
  const latest = useRef({ lines, tapping, draft });
  latest.current = { lines, tapping, draft };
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

  const shown = tapping?.marks ?? notes.lines;
  const input = useMemo(
    () => ({ lines: shown, duration: audio.duration, title, artist, side, font, cover }),
    [shown, audio, title, artist, side, font, cover],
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
  const request = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      running.current?.abort();
      request.current?.abort();
    },
    [],
  );

  // 영상으로 만들어 두지 않은 손작업은 실수로 잃지 않게 한 번 묻는다.
  const unsaved = draft === 'changed' || tapDirty || (handmade && !result);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [unsaved]);
  const mayDiscard = () => confirm('직접 맞추거나 고친 가사가 사라집니다. 계속할까요?');

  const seek = useCallback((time: number) => {
    player.current!.currentTime = Math.min(Math.max(0, time), audio.duration);
  }, [audio]);

  function applyLyric(id: number | string, next: LyricLine[]) {
    setLyricId(id);
    setLines(next);
    setOffset(0);
    setTapping(null);
    setHandmade(false);
  }

  /** 사용자가 붙여넣은 글(pasted)은 다시 받아 올 수 없으므로 처음부터 손댄 것으로 본다. */
  function startTapping(next: Tapping, from: 'current' | 'found' | 'pasted') {
    player.current!.pause();
    seek(0);
    setNotice(null);
    setTapping(next);
    setTapOrigin(from === 'pasted' ? null : next);
    setTapReplaces(from !== 'current');
  }

  async function chooseLyric(value: string) {
    const plain = found.plains.find((item) => plainValue(item) === value);
    if (plain) return startTapping(tapPlain(plain.text), 'found');
    if (value === DESCRIBED) return startTapping(tapPlain(described!), 'found');
    if (handmade && !mayDiscard()) return;
    const candidate = found.lyrics.find((item) => String(item.id) === value);
    if (candidate) return applyLyric(candidate.id, linesOf(candidate));
    const before = latest.current;
    const controller = new AbortController();
    request.current = controller;
    setSearching(true);
    setNotice('유튜브 자막을 불러오고 있습니다.');
    try {
      const next = await fetchCaption(captions!.url, value, controller.signal);
      // 불러오는 사이에 가사를 고쳤다면 고친 가사를 지킨다.
      if (unchanged(before)) applyLyric(value, next);
      setNotice(null);
    } catch (cause) {
      if (controller.signal.aborted) return;
      console.error(cause);
      setNotice('유튜브 자막을 불러오지 못했습니다. ' + (cause as Error).message);
    } finally {
      setSearching(false);
    }
  }

  const unchanged = (before: typeof latest.current) =>
    latest.current.draft === 'closed' && latest.current.lines === before.lines && latest.current.tapping === before.tapping;

  async function searchAgain() {
    const before = latest.current;
    const controller = new AbortController();
    request.current = controller;
    setSearching(true);
    setNotice(null);
    try {
      const next = await lookupSong({ artist, title }, audio.duration, controller.signal);
      // 확실한 곡의 시간 없는 가사가 있으면, 다른 곡일 수 있는 가사를 대신 넣지 않는다.
      const lyric = next.lyric ?? (next.plain ? null : next.lyrics[0]) ?? null;
      setFound(next);
      // 못 찾았거나 직접 손댄 가사가 있으면 쓰던 가사를 지키고 후보 목록만 바꾼다.
      const free = !handmade && unchanged(before);
      const replace = lyric !== null && free;
      if (replace) applyLyric(lyric.id, linesOf(lyric));
      else setLyricId((current) => (typeof current === 'string' ? current : null));
      const track = next.track ?? next.tracks[0];
      if (track) setCoverUrl(track.cover);
      const tap = !lyric && next.plain && !before.lines.length && free;
      if (tap) startTapping(tapPlain(next.plain!.text), 'found');
      const missing = '이 이름으로 시간이 있는 가사를 찾지 못했습니다.';
      const outcome = replace
        ? null
        : lyric
          ? "쓰던 가사는 그대로 두었습니다. 찾은 가사는 '가사 버전'에서 고를 수 있습니다."
          : tap
            ? missing + ' 시간 없는 가사를 가져왔습니다.'
            : missing + ((next.plain || described) && !before.tapping ? " 시간 없는 가사는 '가사 버전'에서 고를 수 있습니다." : '');
      setNotice(next.warnings[0] ?? outcome);
    } catch (cause) {
      if (!controller.signal.aborted) throw cause;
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
        <button type="button" className="button quiet" onClick={() => (!unsaved || mayDiscard()) && onReset()} disabled={!!job}>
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
              <button type="button" className="button primary" onClick={makeVideo} disabled={!scene || searching || !!tapping || coverPending || notes.readingBusy || notes.translationBusy}>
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
          <Stage audio={audio} scene={scene} offset={tapping ? 0 : offset} player={player} onActive={setActive} onSeek={seek} spaceToggles={!tapping} />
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
          plains={[
            ...found.plains.map((item) => ({ value: plainValue(item), label: item.artist + ' - ' + item.title })),
            ...(described === null ? [] : [{ value: DESCRIBED, label: '유튜브 영상 설명란' }]),
          ]}
          lyricId={lyricId}
          onLyric={chooseLyric}
          duration={audio.duration}
          source={lines}
          notes={notes}
          onLines={(next, replacing) => {
            if (replacing && handmade && !mayDiscard()) return false;
            if (replacing) setOffset(0);
            setLines(next);
            setLyricId(null);
            setHandmade(true);
            return true;
          }}
          onPlain={(text) => startTapping(tapPlain(text), 'pasted')}
          onRetime={() => startTapping(tapTimed(lines, offset), 'current')}
          tapper={
            tapping && (
              <Tapper
                tapping={tapping}
                onChange={setTapping}
                onApply={() => {
                  if (tapDirty) {
                    const left = tapping.texts.length - nextIndex(tapping);
                    const warning = tapReplaces
                      ? '쓰던 가사가 방금 맞춘 가사로 바뀝니다. 쓰던 가사에 직접 맞추거나 고친 내용은 사라집니다. 계속할까요?'
                      : left && '아직 맞추지 않은 ' + left + '줄은 사라집니다. 맞춘 줄만 적용할까요?';
                    if (handmade && warning && !confirm(warning)) return;
                    setLines(tapping.marks);
                    setLyricId(null);
                    setHandmade(true);
                    setOffset(0);
                  }
                  setNotice(null);
                  setTapping(null);
                }}
                dirty={tapDirty}
                onDraft={setDraft}
                onClose={() => {
                  setNotice(null);
                  setTapping(null);
                }}
                player={player}
                onSeek={seek}
              />
            )
          }
          locked={tapDirty}
          onDraft={setDraft}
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
