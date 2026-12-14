import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { UPLOAD_ONLY, type YoutubeStatus } from '../lib/youtube.ts';

export type Source = { kind: 'url'; url: string } | { kind: 'file'; file: File };

type Props = {
  youtube: YoutubeStatus | null;
  /** 진행 중인 단계. 대기 중이면 null */
  step: number | null;
  error: string | null;
  onOpen: (source: Source) => void;
  onCancel: () => void;
};

const STEPS = ['노래를 듣고 있습니다', '표지와 가사를 찾고 있습니다'];

export function Intake({ youtube, step, error, onOpen, onCancel }: Props) {
  const [url, setUrl] = useState('');
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const busy = step !== null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (url.trim()) onOpen({ kind: 'url', url });
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file && !busy) onOpen({ kind: 'file', file });
  }

  return (
    <main
      className="intake"
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={drop}
    >
      <p className="wordmark">가사지</p>
      <div className="intake-frame">
        <button type="button" className="sleeve" data-active={dragging || undefined} disabled={busy} onClick={() => picker.current!.click()}>
          <svg viewBox="0 0 200 200" aria-hidden="true">
            {[34, 44, 54, 64, 74, 84].map((radius) => (
              <circle key={radius} cx="100" cy="100" r={radius} />
            ))}
            <circle className="label" cx="100" cy="100" r="22" />
          </svg>
          <span className="sleeve-title">{dragging ? '여기에 놓으세요' : '음원 파일 올리기'}</span>
          <span className="sleeve-note">mp3, m4a, wav, flac, ogg</span>
        </button>
        <input
          ref={picker}
          type="file"
          accept="audio/*,.mp3,.m4a,.wav,.flac,.ogg,.opus"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onOpen({ kind: 'file', file });
          }}
        />

        {busy ? (
          <div className="verse" role="status">
            {STEPS.map((text, index) => (
              <p key={text} className="verse-line" data-state={index === step ? 'now' : index < step ? 'past' : 'next'}>
                {text}
              </p>
            ))}
            <p className="verse-line" data-state="next">
              곧 영상을 볼 수 있습니다
            </p>
            <button type="button" className="button quiet" onClick={onCancel}>
              취소
            </button>
          </div>
        ) : (
          <div className="verse">
            <p className="verse-line" data-state="past">
              노래 한 곡이면
            </p>
            <h1 className="verse-line" data-state="now">
              가사 영상이 됩니다
            </h1>
            {UPLOAD_ONLY ? (
              <div className="link-form">
                <button type="button" className="button primary" onClick={() => picker.current!.click()}>
                  음원 파일 고르기
                </button>
                <p className="hint">
                  유튜브 주소로 만들려면 <a href="https://github.com/gminji/lyric-video-maker#실행">내 PC에서 실행</a>해 주세요.
                </p>
              </div>
            ) : (
              <form className="link-form" onSubmit={submit}>
                <label htmlFor="link">유튜브 주소</label>
                <div className="link-row">
                  <input
                    id="link"
                    type="text"
                    inputMode="url"
                    autoComplete="off"
                    placeholder="https://youtu.be/..."
                    value={url}
                    disabled={!youtube?.enabled}
                    onChange={(event) => setUrl(event.target.value)}
                  />
                  <button type="submit" className="button primary" disabled={!youtube?.enabled || !url.trim()}>
                    가져오기
                  </button>
                </div>
                {youtube?.reason && <p className="hint">{youtube.reason}</p>}
              </form>
            )}
            {error && (
              <p className="notice" role="alert">
                {error}
              </p>
            )}
            <p className="verse-line small" data-state="next">
              표지와 가사는 자동으로 찾습니다
            </p>
          </div>
        )}
      </div>
      <p className="rights">직접 사용할 권리가 있는 노래만 이용해 주세요. 올린 파일은 서버로 전송되지 않고 이 브라우저에서만 처리됩니다.</p>
    </main>
  );
}
