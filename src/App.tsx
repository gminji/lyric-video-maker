import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Editor, type Project } from './components/Editor.tsx';
import { Intake, type Source } from './components/Intake.tsx';
import { loadAudio, readFileMeta } from './lib/audio.ts';
import { captionLabel, pickCaption } from './lib/captions.ts';
import { DEFAULT_PALETTE, type Palette } from './lib/palette.ts';
import { lookupSong } from './lib/sources.ts';
import { guessSong } from './lib/title.ts';
import { UPLOAD_ONLY, fetchCaption, fetchYoutubeAudio, fetchYoutubeStatus, type YoutubeMeta, type YoutubeStatus } from './lib/youtube.ts';

const MIN_CAPTION_LINES = 4;

export function App() {
  const [youtube, setYoutube] = useState<YoutubeStatus | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [palette, setPalette] = useState<Palette>(DEFAULT_PALETTE);
  const job = useRef<AbortController | null>(null);
  const opened = useRef(0);

  useEffect(() => {
    if (UPLOAD_ONLY) return;
    fetchYoutubeStatus().then(setYoutube, (cause) => {
      console.error(cause);
      setYoutube({ enabled: false, reason: '서버에 연결하지 못해 파일 업로드만 됩니다.' });
    });
  }, []);

  async function open(source: Source) {
    job.current?.abort();
    const controller = new AbortController();
    job.current = controller;
    const { signal } = controller;
    setError(null);
    setStep(0);
    try {
      const { blob, meta }: { blob: Blob; meta: YoutubeMeta } =
        source.kind === 'url'
          ? await fetchYoutubeAudio(source.url, signal)
          : { blob: source.file, meta: await readFileMeta(source.file) };
      signal.throwIfAborted();
      const audio = await loadAudio(blob);
      try {
        signal.throwIfAborted();
        setStep(1);
        const guess = guessSong(meta);
        const found = await lookupSong(guess, audio.duration, signal);
        signal.throwIfAborted();
        const captions = source.kind === 'url' && meta.captions ? { url: source.url, ...meta.captions } : null;
        const notices = found.warnings.slice(0, 1);
        let caption: Project['caption'] = null;
        if (captions && !found.lyric) {
          const { code, unsure } = pickCaption(captions, meta.title);
          const label = captionLabel(code, captions.names[code]);
          try {
            const lines = await fetchCaption(captions.url, code, signal);
            // 곡 제목이나 인사말만 적은 자막이 있다.
            if (lines.filter((line) => line.text).length < MIN_CAPTION_LINES) throw new Error('자막이 너무 짧아 가사로 보기 어렵습니다.');
            caption = { code, lines };
            notices.unshift('맞는 가사를 찾지 못해 유튜브 영상에 달린 자막(' + label + ')을 넣었습니다.' + (unsure ? ' 노래를 번역한 자막일 수 있습니다.' : ''));
          } catch (cause) {
            signal.throwIfAborted();
            console.error(cause);
            notices.unshift('유튜브 자막(' + label + ')을 넣지 못했습니다. ' + (cause as Error).message);
          }
        }
        setProject({ key: ++opened.current, audio, guess, found, captions, caption, notice: notices.join(' ') || null });
        setStep(null);
      } catch (cause) {
        URL.revokeObjectURL(audio.url);
        throw cause;
      }
    } catch (cause) {
      if (signal.aborted) return;
      console.error(cause);
      setError((cause as Error).message);
      setStep(null);
    }
  }

  function cancel() {
    job.current?.abort();
    setStep(null);
  }

  function reset() {
    if (project) URL.revokeObjectURL(project.audio.url);
    setProject(null);
    setPalette(DEFAULT_PALETTE);
  }

  const theme = { '--hue': palette.hue.toFixed(1), '--tint': palette.tint.toFixed(3) } as CSSProperties;
  return (
    <div className="room" style={theme}>
      {project ? (
        <Editor key={project.key} project={project} onPalette={setPalette} onReset={reset} />
      ) : (
        <Intake youtube={youtube} step={step} error={error} onOpen={open} onCancel={cancel} />
      )}
    </div>
  );
}
