import { useEffect, useMemo, useRef, useState } from 'react';
import { canRead, detectSong, languageOf, splitBilingual, VIEWER_LANGUAGES, type ViewerLanguage } from '../lib/language.ts';
import { formatTime, type LyricLine } from '../lib/lrc.ts';
import { readLines } from '../lib/reading/index.ts';
import { readStored, writeStored } from '../lib/storage.ts';
import { QuotaError, recallTranslation, rememberTranslation, translateLines, type TranslateEngine } from '../lib/translate.ts';

const VIEWER_KEY = 'gasaji:viewer';

function savedViewer(): ViewerLanguage {
  const saved = readStored(VIEWER_KEY);
  return saved && saved in VIEWER_LANGUAGES ? (saved as ViewerLanguage) : 'ko';
}

/** 고치기를 시작한 시점의 내용. 그사이 번역이 도착하거나 언어를 바꿔도 이것과 견줘 바뀐 줄만 저장한다. */
export type EditBase = { viewer: ViewerLanguage; lines: LyricLine[] };
type Notes = ReadonlyMap<string, string>;

const noteKey = (viewer: ViewerLanguage, text: string) => viewer + '\n' + text;
const withNotes = (before: Notes, viewer: ViewerLanguage, found: Iterable<[string, string]>): Notes => {
  const next = new Map(before);
  for (const [text, note] of found) next.set(noteKey(viewer, text), note);
  return next;
};

/** 가사에 발음과 번역을 붙인다. 같은 가사 줄은 한 번만 처리하고, 직접 고친 내용이 항상 우선한다. */
export function useAnnotations(lines: LyricLine[]) {
  const [viewer, setViewerState] = useState(savedViewer);
  // null이면 노래 언어에 따라 자동으로 정한다.
  const [readingChoice, setReadingChoice] = useState<boolean | null>(null);
  const [translationChoice, setTranslationChoice] = useState<boolean | null>(null);
  const [readings, setReadings] = useState<Notes>(new Map());
  const [translations, setTranslations] = useState<Notes>(new Map());
  const [readingEdits, setReadingEdits] = useState<Notes>(new Map());
  const [translationEdits, setTranslationEdits] = useState<Notes>(new Map());
  const [readingBusy, setReadingBusy] = useState(false);
  const [translationBusy, setTranslationBusy] = useState(false);
  const [readingProblem, setReadingProblem] = useState<string | null>(null);
  const [translationProblem, setTranslationProblem] = useState<{ message: string; quota: boolean } | null>(null);
  const [engine, setEngine] = useState<{ kind: TranslateEngine; attempt: number }>({ kind: 'online', attempt: 0 });

  const song = useMemo(() => detectSong(lines), [lines]);
  const parts = useMemo(() => lines.map((line) => splitBilingual(line.text, viewer, song)), [lines, viewer, song]);
  const foreign = lines.length > 0 && song.main !== viewer;
  const showReading = readingChoice ?? (foreign && canRead(song.main, viewer));
  const showTranslation = translationChoice ?? foreign;

  const known = useRef({ readings, translations });
  known.current = { readings, translations };

  useEffect(() => {
    if (!showReading) return;
    const missing = [...new Set(parts.map((part) => part.original))].filter((text) => {
      const language = languageOf(text, song);
      return language && canRead(language, viewer) && !known.current.readings.has(noteKey(viewer, text));
    });
    if (!missing.length) return;
    let stale = false;
    setReadingBusy(true);
    setReadingProblem(null);
    readLines(missing, song, viewer)
      .then(
        (found) => {
          if (!stale) setReadings((before) => withNotes(before, viewer, missing.map((text) => [text, found.get(text) ?? ''])));
        },
        (cause) => {
          if (stale) return;
          console.error(cause);
          setReadingProblem('발음 사전을 불러오지 못했습니다. 인터넷 연결을 확인하고 발음을 껐다 켜 주세요.');
        },
      )
      .finally(() => {
        if (!stale) setReadingBusy(false);
      });
    return () => {
      stale = true;
      setReadingBusy(false);
    };
  }, [parts, song, viewer, showReading]);

  useEffect(() => {
    setTranslationProblem(null);
    if (!showTranslation) return;
    const missing: string[] = [];
    const recalled: [string, string][] = [];
    for (const { original, translation } of parts) {
      const language = languageOf(original, song);
      if (!language || language === viewer || translation || known.current.translations.has(noteKey(viewer, original))) continue;
      const saved = recallTranslation(original, viewer);
      if (saved === null) missing.push(original);
      else recalled.push([original, saved]);
    }
    if (recalled.length) setTranslations((before) => withNotes(before, viewer, recalled));
    if (!missing.length) return;

    const controller = new AbortController();
    const { signal } = controller;
    setTranslationBusy(true);
    translateLines(missing, song, viewer, engine.kind, signal, (found) => {
      if (signal.aborted) return;
      for (const [text, translation] of found) rememberTranslation(text, viewer, translation);
      setTranslations((before) => withNotes(before, viewer, found));
    })
      .catch((cause) => {
        if (signal.aborted) return;
        console.error(cause);
        setTranslationProblem({ message: (cause as Error).message, quota: cause instanceof QuotaError });
      })
      .finally(() => {
        if (!signal.aborted) setTranslationBusy(false);
      });
    return () => {
      controller.abort();
      setTranslationBusy(false);
    };
  }, [parts, song, viewer, showTranslation, engine]);

  const annotated = useMemo<LyricLine[]>(
    () =>
      lines.map((line, index) => {
        const { original, translation } = parts[index];
        const key = noteKey(viewer, original);
        const reading = showReading ? (readingEdits.get(key) ?? readings.get(key)) : undefined;
        const meaning = showTranslation ? (translationEdits.get(key) ?? translation ?? translations.get(key)) : undefined;
        return { time: line.time, text: original, reading: reading || undefined, translation: meaning && meaning !== original ? meaning : undefined };
      }),
    [lines, parts, viewer, showReading, showTranslation, readings, translations, readingEdits, translationEdits],
  );

  /** 시간표가 붙은 글에서 바뀐 줄만 골라 반영한다. 반복되는 소절은 함께 바뀐다. */
  function edited(before: Notes, field: 'reading' | 'translation', written: LyricLine[], base: EditBase): Notes {
    const byTime = new Map(written.map((line) => [formatTime(line.time, 2), line.text]));
    const changes = base.lines.flatMap((line): [string, string][] => {
      const text = byTime.get(formatTime(line.time, 2));
      return line.text && text !== undefined && text !== (line[field] ?? '') ? [[line.text, text]] : [];
    });
    return withNotes(before, base.viewer, changes);
  }

  return {
    lines: annotated,
    song,
    viewer,
    setViewer: (next: ViewerLanguage) => {
      writeStored(VIEWER_KEY, next);
      setEngine({ kind: 'online', attempt: 0 });
      setViewerState(next);
    },
    showReading,
    setShowReading: (show: boolean) => {
      setReadingProblem(null);
      setReadingChoice(show);
    },
    showTranslation,
    setShowTranslation: (show: boolean) => setTranslationChoice(show),
    readingBusy,
    translationBusy,
    readingProblem,
    translationProblem,
    engine: engine.kind,
    retry: (kind: TranslateEngine) => setEngine((before) => ({ kind, attempt: before.attempt + 1 })),
    editReadings: (written: LyricLine[], base: EditBase) => setReadingEdits((before) => edited(before, 'reading', written, base)),
    editTranslations: (written: LyricLine[], base: EditBase) => setTranslationEdits((before) => edited(before, 'translation', written, base)),
  };
}

export type Annotations = ReturnType<typeof useAnnotations>;
