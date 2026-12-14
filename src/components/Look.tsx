import { useRef } from 'react';
import { languageName, VIEWER_LANGUAGES, type ViewerLanguage } from '../lib/language.ts';
import { FONTS, type FontKey, type Side } from '../lib/render.ts';
import type { Annotations } from './useAnnotations.ts';

type Props = {
  side: Side;
  onSide: (side: Side) => void;
  font: FontKey;
  onFont: (font: FontKey) => void;
  covers: string[];
  coverUrl: string | null;
  onCover: (url: string) => void;
  onUpload: (file: File) => void;
  hasLyrics: boolean;
  notes: Annotations;
};

const SIDES: { key: Side; label: string }[] = [
  { key: 'left', label: '표지 왼쪽' },
  { key: 'right', label: '표지 오른쪽' },
];

const thumbnail = (url: string) => url.replace('/1200x1200bb.', '/200x200bb.');

export function Look({ side, onSide, font, onFont, covers, coverUrl, onCover, onUpload, hasLyrics, notes }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <section className="look" aria-label="화면 꾸미기">
      <fieldset className="covers">
        <legend>앨범 표지</legend>
        <div className="cover-row">
          {covers.map((url, index) => (
            <button key={url} type="button" className="cover" aria-pressed={url === coverUrl} aria-label={'표지 후보 ' + (index + 1)} onClick={() => onCover(url)}>
              <img src={thumbnail(url)} alt="" loading="lazy" />
            </button>
          ))}
          <button type="button" className="cover add" onClick={() => picker.current!.click()}>
            직접
            <br />
            올리기
          </button>
        </div>
        <input
          ref={picker}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onUpload(file);
          }}
        />
      </fieldset>

      <fieldset>
        <legend>배치</legend>
        <div className="choices">
          {SIDES.map(({ key, label }) => (
            <label key={key} className="choice">
              <input type="radio" name="side" value={key} checked={side === key} onChange={() => onSide(key)} />
              <svg viewBox="0 0 48 27" aria-hidden="true">
                <rect className="pic" x={key === 'left' ? 4 : 28} y="5" width="16" height="17" rx="1.5" />
                <path d={key === 'left' ? 'M25 8h16M25 13.5h19M25 19h12' : 'M4 8h16M4 13.5h19M4 19h12'} />
              </svg>
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>글꼴</legend>
        <div className="choices">
          {(Object.keys(FONTS) as FontKey[]).map((key) => (
            <label key={key} className="choice">
              <input type="radio" name="font" value={key} checked={font === key} onChange={() => onFont(key)} />
              <span className="specimen" style={{ fontFamily: FONTS[key].family }} aria-hidden="true">
                가
              </span>
              {FONTS[key].label}
            </label>
          ))}
        </div>
      </fieldset>

      {hasLyrics && (
        <fieldset>
          <legend>{languageName(notes.song.main)} 가사에 함께 표시</legend>
          <div className="choices">
            <label className="choice toggle">
              <input type="checkbox" checked={notes.showReading} onChange={(event) => notes.setShowReading(event.target.checked)} />
              <span className="mark" aria-hidden="true" />
              발음
            </label>
            <label className="choice toggle">
              <input type="checkbox" checked={notes.showTranslation} onChange={(event) => notes.setShowTranslation(event.target.checked)} />
              <span className="mark" aria-hidden="true" />
              번역
            </label>
            <label className="viewer">
              <span>번역 언어</span>
              <select value={notes.viewer} onChange={(event) => notes.setViewer(event.target.value as ViewerLanguage)}>
                {Object.entries(VIEWER_LANGUAGES).map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </fieldset>
      )}
    </section>
  );
}
