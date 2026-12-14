import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { formatTime } from '../lib/lrc.ts';
import { markLine, markPause, nextIndex, redoFrom, replaceTexts, type Tapping } from '../lib/tapping.ts';

/** 글상자가 닫혀 있는지, 열려 있는지, 열어서 내용을 바꿨는지 */
export type DraftState = 'closed' | 'open' | 'changed';
export const DISCARD_DRAFT = '고친 내용이 사라집니다. 닫을까요?';

type Props = {
  tapping: Tapping;
  onChange: (next: Tapping) => void;
  onApply: () => void;
  onClose: () => void;
  /** 닫으면 잃는 것이 있는지 */
  dirty: boolean;
  onDraft: (state: DraftState) => void;
  player: RefObject<HTMLAudioElement | null>;
  onSeek: (time: number) => void;
};

/** 다시 찍을 줄보다 이만큼 앞에서부터 들려준다. */
const RUN_UP_SECONDS = 3;

/** 노래를 들으며 줄이 시작될 때마다 눌러 시간을 찍는다. */
export function Tapper({ tapping, onChange, onApply, onClose, dirty, onDraft, player, onSeek }: Props) {
  const { texts, marks } = tapping;
  const next = nextIndex(tapping);
  const done = next === texts.length;
  const list = useRef<HTMLOListElement>(null);
  const pad = useRef<HTMLButtonElement>(null);
  /** 손가락으로 화면을 밀다가 칸을 건드린 것이면 방금 한 일을 되돌린다. */
  const takeBack = useRef<(() => void) | null>(null);
  /** 마우스로 누른 단추에 남은 초점인지, 탭 키로 옮긴 초점인지 */
  const pointed = useRef(true);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [draft, setDraft] = useState<string | null>(null);
  // 찍은 시각은 0.01초로 반올림되어 지금 시각보다 조금 클 수 있다.
  const behind = marks.length > 0 && time < marks.at(-1)!.time - 0.01;

  const draftState = draft === null ? 'closed' : draft === texts.join('\n') ? 'open' : 'changed';
  useEffect(() => {
    onDraft(draftState);
    return () => onDraft('closed');
  }, [draftState, onDraft]);

  useEffect(() => {
    const element = player.current!;
    const sync = () => {
      setPlaying(!element.paused);
      setTime(element.currentTime);
    };
    sync();
    const events = ['play', 'pause', 'timeupdate', 'seeked'] as const;
    events.forEach((name) => element.addEventListener(name, sync));
    return () => events.forEach((name) => element.removeEventListener(name, sync));
  }, [player]);

  function put(mark: typeof markLine) {
    const now = player.current!.currentTime;
    setTime(now);
    onChange(mark(tapping, now));
  }

  function press() {
    const element = player.current!;
    takeBack.current = null;
    if (element.paused) {
      void element.play();
      takeBack.current = () => element.pause();
    } else if (!done) {
      put(markLine);
      takeBack.current = () => onChange(tapping);
    }
  }

  function redo(index: number) {
    onSeek(marks[index].time - RUN_UP_SECONDS);
    onChange(redoFrom(tapping, index));
  }

  useEffect(() => {
    if (draft !== null) return;
    const onPointer = () => {
      pointed.current = true;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'Tab') pointed.current = false;
      if (event.code !== 'Space') return;
      const control = (event.target as HTMLElement).closest('button, a, input, select, textarea');
      if (control?.matches('select, textarea, input:not([type=range], [type=radio], [type=checkbox])')) return;
      // 탭 키로 고른 단추는 스페이스바로 눌려야 한다. 마우스로 누른 단추에 남은 초점은 무시하고 줄을 찍는다.
      if (control && control !== pad.current && !control.matches('[type=range]') && !pointed.current) return;
      event.preventDefault();
      if (event.type === 'keydown' && !event.repeat) press();
    };
    addEventListener('pointerdown', onPointer, true);
    addEventListener('keydown', onKey);
    addEventListener('keyup', onKey);
    return () => {
      removeEventListener('pointerdown', onPointer, true);
      removeEventListener('keydown', onKey);
      removeEventListener('keyup', onKey);
    };
  });

  useEffect(() => {
    const row = list.current?.children[marks.length] as HTMLElement | undefined;
    if (!row) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    list.current!.scrollTo({ top: row.offsetTop - list.current!.clientHeight * 0.4, behavior: calm ? 'auto' : 'smooth' });
  }, [marks.length, draft]);

  function close() {
    if (dirty && !confirm('맞추던 가사와 시간이 사라집니다. 그만둘까요?')) return;
    onClose();
  }

  if (draft !== null) {
    const apply = (event: FormEvent) => {
      event.preventDefault();
      const { tapping: edited, lost } = replaceTexts(tapping, draft);
      if (!edited.texts.length) return;
      if (lost && !confirm('이미 맞춘 ' + lost + '줄은 시간을 다시 맞춰야 합니다. 계속할까요?')) return;
      if (lost) onSeek(edited.marks.at(-1)?.time ?? 0);
      if (edited.texts.join('\n') !== texts.join('\n')) onChange(edited);
      setDraft(null);
    };
    return (
      <form className="draft" onSubmit={apply}>
        <label htmlFor="draft">한 줄에 한 소절씩 적어 주세요. 낱말을 고치거나 줄을 지워도 맞춘 시간은 남습니다.</label>
        <textarea id="draft" value={draft} autoFocus spellCheck={false} onChange={(event) => setDraft(event.target.value)} />
        <div className="row">
          <button type="submit" className="ink-button solid" disabled={!draft.trim()}>
            적용
          </button>
          <button type="button" className="ink-button" onClick={() => (draftState === 'open' || confirm(DISCARD_DRAFT)) && setDraft(null)}>
            닫기
          </button>
        </div>
      </form>
    );
  }

  const prompt = !playing
    ? '눌러서 노래를 재생하세요'
    : behind
      ? '이미 맞춘 곳을 듣고 있습니다'
      : done
        ? '모든 줄을 맞췄습니다'
        : '이 줄이 시작될 때 누르세요 · ' + (next + 1) + ' / ' + texts.length;

  return (
    <>
      <p className="sheet-notice">노래를 들으며 각 줄이 시작될 때 아래 칸이나 스페이스바를 누르세요. 맞춘 줄은 미리보기에 바로 나옵니다.</p>
      <button
        type="button"
        ref={pad}
        className="tap"
        onPointerDown={(event) => event.button === 0 && press()}
        onPointerCancel={() => takeBack.current?.()}
        onKeyDown={(event) => event.key === 'Enter' && event.repeat && event.preventDefault()}
        // 엔터 키와 화면 읽기 프로그램은 누름 없이 click만 보낸다.
        onClick={(event) => event.detail === 0 && press()}
        data-idle={(playing && (behind || done)) || undefined}
      >
        <span className="tap-prompt">{prompt}</span>
        <span className="tap-line">{done ? '적용을 누르면 영상에 들어갑니다' : texts[next]}</span>
      </button>
      <div className="row">
        <button type="button" className="ink-button" disabled={!marks.at(-1)?.text || behind} onClick={() => put(markPause)} title="노래가 쉬는 동안 가사를 비웁니다">
          간주 시작
        </button>
        <button type="button" className="ink-button" disabled={!marks.length} onClick={() => redo(marks.length - 1)}>
          한 줄 되돌리기
        </button>
      </div>
      <ol className="lines" ref={list}>
        {marks.map((mark, index) => (
          <li key={index}>
            <button type="button" className="line" onClick={() => onSeek(mark.time)}>
              <span className="cue">{formatTime(mark.time)}</span>
              <span className="words">{mark.text || '(간주)'}</span>
            </button>
            <button type="button" className="align" onClick={() => redo(index)} title="이 줄부터 시간을 다시 맞춥니다">
              여기부터 다시
            </button>
          </li>
        ))}
        {texts.slice(next).map((text, index) => (
          <li key={marks.length + index} data-now={index === 0 || undefined}>
            <div className="line">
              <span className="cue">–</span>
              <span className="words">{text}</span>
            </div>
          </li>
        ))}
      </ol>
      <div className="row">
        <button type="button" className="ink-button solid" disabled={next === 0} onClick={onApply}>
          {done || next === 0 ? '적용' : '맞춘 ' + next + '줄만 적용'}
        </button>
        {!texts.some((text) => text.includes('\n')) && (
          <button type="button" className="ink-button" onClick={() => setDraft(texts.join('\n'))}>
            가사 고치기
          </button>
        )}
        <button type="button" className="ink-button" onClick={close}>
          닫기
        </button>
      </div>
    </>
  );
}
