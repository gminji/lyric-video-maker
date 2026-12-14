import { useEffect, useRef, useState, type FormEvent } from 'react';
import { formatLrc, formatTime, parseLrc, type LyricLine } from '../lib/lrc.ts';
import type { LyricsCandidate } from '../lib/match.ts';
import { hasBrowserTranslator } from '../lib/translate.ts';
import type { Annotations, EditBase } from './useAnnotations.ts';

type Props = {
  artist: string;
  title: string;
  onArtist: (value: string) => void;
  onTitle: (value: string) => void;
  searching: boolean;
  onSearch: () => void;
  notice: string | null;
  candidates: LyricsCandidate[];
  /** 유튜브 영상에 달린 자막 */
  captions: { code: string; label: string }[];
  lyricId: number | string | null;
  onLyric: (value: string) => void;
  duration: number;
  /** 고치기 전의 원문 */
  source: LyricLine[];
  onLines: (lines: LyricLine[]) => void;
  notes: Annotations;
  offset: number;
  onOffset: (offset: number) => void;
  active: number;
  onSeek: (line: LyricLine) => void;
  onAlign: (line: LyricLine) => void;
};

function describe(candidate: LyricsCandidate, duration: number): string {
  const gap = Math.round(candidate.duration - duration);
  const note = gap === 0 ? '길이 같음' : Math.abs(gap) + '초 ' + (gap > 0 ? '김' : '짧음');
  return formatTime(candidate.duration) + ' (' + note + ') ' + candidate.artist + ' - ' + candidate.title;
}

type DraftKind = 'text' | 'reading' | 'translation';
const DRAFTS: Record<DraftKind, { button: string; help: string }> = {
  text: { button: '가사 고치기', help: '줄마다 [분:초] 시간이 붙은 LRC 가사를 넣어 주세요.' },
  reading: { button: '발음 고치기', help: '시간은 그대로 두고 발음만 고쳐 주세요. 반복되는 소절은 함께 바뀝니다.' },
  translation: { button: '번역 고치기', help: '시간은 그대로 두고 번역만 고쳐 주세요. 반복되는 소절은 함께 바뀝니다.' },
};

const round = (value: number) => Math.round(value * 100) / 100;

export function Sheet(props: Props) {
  const { candidates, captions, lyricId, duration, source, notes, offset, active } = props;
  const { lines } = notes;
  const list = useRef<HTMLOListElement>(null);
  const [draft, setDraft] = useState<{ kind: DraftKind; value: string; base: EditBase } | null>(null);
  const [draftError, setDraftError] = useState(false);

  useEffect(() => {
    const row = list.current?.children[active] as HTMLElement | undefined;
    if (!row || list.current!.matches(':hover')) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    list.current!.scrollTo({ top: row.offsetTop - list.current!.clientHeight * 0.4, behavior: calm ? 'auto' : 'smooth' });
  }, [active]);

  function applyDraft(event: FormEvent) {
    event.preventDefault();
    const { kind, value, base } = draft!;
    const parsed = parseLrc(value);
    if (!parsed.length) return setDraftError(true);
    if (kind === 'text') props.onLines(parsed);
    else if (kind === 'reading') notes.editReadings(parsed, base);
    else notes.editTranslations(parsed, base);
    setDraft(null);
  }

  function openDraft(kind: DraftKind) {
    setDraftError(false);
    const value = formatLrc(kind === 'text' ? source : lines.filter((line) => line.text).map((line) => ({ time: line.time, text: line[kind] ?? '' })));
    setDraft({ kind, value, base: { viewer: notes.viewer, lines } });
  }

  const choices = candidates.length + captions.length;
  const chosen = candidates.find((item) => item.id === lyricId);
  const mismatch = chosen && Math.abs(chosen.duration - duration) > 3;

  return (
    <aside className="sheet" aria-label="가사">
      <form
        className="credits"
        onSubmit={(event) => {
          event.preventDefault();
          props.onSearch();
        }}
      >
        <label>
          <span>곡명</span>
          <input className="credit-title" value={props.title} onChange={(event) => props.onTitle(event.target.value)} />
        </label>
        <label>
          <span>가수</span>
          <input value={props.artist} onChange={(event) => props.onArtist(event.target.value)} />
        </label>
        <button type="submit" className="ink-button" disabled={props.searching || !props.title.trim()}>
          {props.searching ? '찾는 중' : '이 이름으로 다시 찾기'}
        </button>
      </form>

      {props.notice && (
        <p className="sheet-notice" role="status">
          {props.notice}
        </p>
      )}

      {draft !== null ? (
        <form className="draft" onSubmit={applyDraft}>
          <label htmlFor="draft">{DRAFTS[draft.kind].help}</label>
          <textarea
            id="draft"
            value={draft.value}
            spellCheck={false}
            placeholder={'[00:12.30]첫 번째 줄\n[00:16.80]두 번째 줄'}
            onChange={(event) => {
              setDraft({ ...draft, value: event.target.value });
              setDraftError(false);
            }}
          />
          {draftError && (
            <p className="sheet-notice" role="alert">
              시간을 찾지 못했습니다. [00:12.30]처럼 줄 앞에 시간을 적어 주세요.
            </p>
          )}
          <div className="row">
            <button type="submit" className="ink-button solid">
              적용
            </button>
            <button type="button" className="ink-button" onClick={() => setDraft(null)}>
              닫기
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="sheet-tools">
            {choices > 0 && (
              <label className="version">
                <span>가사 버전</span>
                <select value={lyricId ?? ''} disabled={props.searching} onChange={(event) => props.onLyric(event.target.value)}>
                  {lyricId === null && <option value="">{lines.length ? '직접 고친 가사' : '골라 주세요'}</option>}
                  {candidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {describe(candidate, duration)}
                    </option>
                  ))}
                  {captions.map(({ code, label }) => (
                    <option key={code} value={code}>
                      유튜브 자막 · {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {mismatch && <p className="sheet-notice">가사와 음원의 길이가 달라 싱크가 어긋날 수 있습니다. 첫 소절이 나올 때 그 줄의 '지금'을 눌러 맞추세요.</p>}
            {(notes.readingBusy || notes.translationBusy) && (
              <p className="sheet-notice" role="status">
                {notes.readingBusy ? '발음을 적고 있습니다. 일본어는 처음 한 번 사전(약 17MB)을 받습니다.' : notes.engine === 'browser' ? '브라우저 번역기로 번역하고 있습니다. 처음에는 번역기를 내려받느라 몇 분 걸릴 수 있습니다.' : '번역하고 있습니다.'}
              </p>
            )}
            {notes.readingProblem && (
              <p className="sheet-notice" role="alert">
                {notes.readingProblem}
              </p>
            )}
            {notes.translationProblem && (
              <div className="sheet-notice" role="alert">
                <p>{notes.translationProblem.message}</p>
                  <div className="row">
                    {!notes.translationProblem.quota && (
                      <button type="button" className="ink-button" onClick={() => notes.retry('online')}>
                        다시 번역
                      </button>
                    )}
                    {hasBrowserTranslator() && (
                      <button type="button" className="ink-button" onClick={() => notes.retry('browser')}>
                        브라우저 번역기로 번역
                      </button>
                    )}
                  </div>
              </div>
            )}
            {lines.length > 0 && (
              <div className="sync" role="group" aria-label="싱크 조정">
                <button type="button" className="ink-button" onClick={() => props.onOffset(round(offset - 0.1))} aria-label="가사 0.1초 빠르게">
                  −0.1
                </button>
                <output>{offset === 0 ? '싱크 그대로' : Math.abs(offset).toFixed(2) + '초 ' + (offset > 0 ? '늦게' : '빠르게')}</output>
                <button type="button" className="ink-button" onClick={() => props.onOffset(round(offset + 0.1))} aria-label="가사 0.1초 늦게">
                  +0.1
                </button>
                <button type="button" className="ink-button" onClick={() => props.onOffset(0)} disabled={offset === 0}>
                  되돌리기
                </button>
              </div>
            )}
          </div>

          {lines.length > 0 ? (
            <ol className="lines" ref={list}>
              {lines.map((line, index) => (
                <li key={index} data-now={index === active || undefined}>
                  <button type="button" className="line" onClick={() => props.onSeek(line)} aria-current={index === active || undefined}>
                    <span className="cue">{formatTime(line.time + offset)}</span>
                    <span className="words">
                      {line.text || '(간주)'}
                      {line.reading && <small className="reading">{line.reading}</small>}
                      {line.translation && <small>{line.translation}</small>}
                    </span>
                  </button>
                  <button type="button" className="align" onClick={() => props.onAlign(line)} title="지금 들리는 소절을 이 줄에 맞춥니다">
                    지금
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <div className="blank">
              <p>시간이 있는 가사를 자동으로 고르지 못했습니다.</p>
              <p>{choices ? '위에서 가사 버전을 고르거나, ' : ''}곡명과 가수를 고쳐 다시 찾거나, 가사를 직접 넣어 주세요.</p>
            </div>
          )}
          <div className="row">
            <button type="button" className="ink-button" onClick={() => openDraft('text')}>
              {lines.length ? DRAFTS.text.button : '가사 직접 넣기'}
            </button>
            {lines.length > 0 && notes.showReading && (
              <button type="button" className="ink-button" onClick={() => openDraft('reading')} disabled={notes.readingBusy}>
                {DRAFTS.reading.button}
              </button>
            )}
            {lines.length > 0 && notes.showTranslation && (
              <button type="button" className="ink-button" onClick={() => openDraft('translation')} disabled={notes.translationBusy}>
                {DRAFTS.translation.button}
              </button>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
