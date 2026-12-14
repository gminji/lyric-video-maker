import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Editor, type Project } from './components/Editor.tsx';
import { Intake, type Source } from './components/Intake.tsx';
import { loadAudio, readFileMeta } from './lib/audio.ts';
import { DEFAULT_PALETTE, type Palette } from './lib/palette.ts';
import { lookupSong } from './lib/sources.ts';
import { guessSong } from './lib/title.ts';
import { UPLOAD_ONLY, fetchYoutubeAudio, fetchYoutubeStatus, type YoutubeStatus } from './lib/youtube.ts';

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
      const { blob, meta } =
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
        setProject({ key: ++opened.current, audio, guess, found });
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
