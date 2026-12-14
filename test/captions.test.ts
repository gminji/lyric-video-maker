import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captionLabel, captionLines, pickCaption } from '../src/lib/captions.ts';
import { captionsOf, isCaptionCode } from '../server/youtube.ts';

const cue = (start: number, length: number, text: string) => ({ tStartMs: start * 1000, dDurationMs: length * 1000, segs: [{ utf8: text }] });
const lines = (...events: object[]) => captionLines({ events }).map(({ time, text }) => [time, text]);

test('자막을 가사 줄로 바꾸고, 긴 공백은 간주로 남긴다', () => {
  assert.deepEqual(lines({ tStartMs: 0, dDurationMs: 9000 }, cue(1, 2, '첫 줄'), cue(3.5, 2, '둘째 줄'), cue(15, 3, '셋째 줄')), [
    [1, '첫 줄'], [3.5, '둘째 줄'], [5.5, ''], [15, '셋째 줄'], [18, ''],
  ]);
});

test('음표와 소리 설명은 지우고 코러스 괄호는 남긴다', () => {
  assert.deepEqual(lines(cue(0, 2, '[음악]'), cue(3, 2, '♪ Hello ♪'), cue(5, 2, '♪♪'), cue(6, 2, '(Oh oh)')), [[3, 'Hello'], [6, '(Oh oh)'], [8, '']]);
  assert.deepEqual(lines(cue(0, 2, '[Music]')), []);
  assert.deepEqual(captionLines({}), []);
});

test('두 줄로 나뉜 문장은 잇고, 원문과 번역은 나눠 둔다', () => {
  assert.deepEqual(lines(cue(0, 2, '너의 목소리가\n들려와')), [[0, '너의 목소리가 들려와'], [2, '']]);
  assert.deepEqual(lines(cue(0, 2, '君の声\n너의 목소리')), [[0, '君の声\n너의 목소리'], [2, '']]);
  assert.deepEqual(lines(cue(0, 2, '君の声が'), cue(0, 2, '너의 목소리')), [[0, '君の声が\n너의 목소리'], [2, '']]);
});

test('한 문장에 영어가 섞인 자막은 번역으로 보지 않는다', () => {
  assert.deepEqual(lines(cue(0, 2, 'Baby I love you\n너를 사랑해'), cue(2, 2, '첫 줄'), cue(4, 2, '둘째 줄')), [
    [0, 'Baby I love you 너를 사랑해'], [2, '첫 줄'], [4, '둘째 줄'], [6, ''],
  ]);
});

test('길이가 없는 자막도 줄을 남긴다', () => {
  assert.deepEqual(lines({ tStartMs: 1000, segs: [{ utf8: '첫 줄' }] }, cue(20, 2, '둘째 줄')), [[1, '첫 줄'], [20, '둘째 줄'], [22, '']]);
});

test('노래방식 자막의 쪼개진 줄은 합치고, 되풀이해 부르는 줄은 남긴다', () => {
  assert.deepEqual(lines(cue(0, 0.5, '라라라'), cue(0.5, 0.5, '라라라'), cue(1, 2, '라라라')), [[0, '라라라'], [3, '']]);
  const both = (start: number) => [cue(start, 0.5, '君の声'), cue(start, 0.5, '너의 목소리')];
  assert.deepEqual(lines(...both(0), ...both(0.5), ...both(1)), [[0, '君の声\n너의 목소리'], [1.5, '']]);
  assert.deepEqual(lines(cue(0, 2, '라라라'), cue(2, 2, '라라라')), [[0, '라라라'], [2, '라라라'], [4, '']]);
});

test('노래를 부르는 언어의 자막을 먼저 고른다', () => {
  const names = { en: 'English', ja: 'Japanese', 'ko-KR': 'Korean', ar: 'Arabic' };
  assert.deepEqual(pickCaption({ names, spoken: 'ja' }, 'Song'), { code: 'ja', unsure: false });
  assert.deepEqual(pickCaption({ names, spoken: 'en-US' }, 'Hype Boy (뉴진스)'), { code: 'ko-KR', unsure: true });
  assert.deepEqual(pickCaption({ names, spoken: 'fr' }, '밤편지'), { code: 'ko-KR', unsure: false });
  assert.deepEqual(pickCaption({ names }, 'YOASOBI「アイドル」'), { code: 'ja', unsure: false });
  assert.deepEqual(pickCaption({ names }, 'Song'), { code: 'ko-KR', unsure: false });
  assert.deepEqual(pickCaption({ names: { fr: 'French', de: 'German' } }, 'Song'), { code: 'fr', unsure: false });
});

test('원문 자막이 없으면 번역일 수 있다고 알린다', () => {
  const names = { zh: 'Chinese', en: 'English', ja: 'Japanese' };
  assert.deepEqual(pickCaption({ names, spoken: 'ko' }, '[MV] IU(아이유) _ Celebrity'), { code: 'en', unsure: true });
  assert.deepEqual(pickCaption({ names, spoken: 'vi' }, '[MV] IU(아이유)_LILAC(라일락)'), { code: 'en', unsure: true });
});

test('자막 이름을 한국어로 보여 준다', () => {
  assert.equal(captionLabel('ko', 'Korean'), '한국어');
  assert.equal(captionLabel('en-nP7-2PuUl7o', 'English - Lyrics'), 'English - Lyrics');
});

test('직접 단 자막만 목록에 넣는다', () => {
  const formats = [{ ext: 'json3', name: 'Korean' }, { ext: 'vtt', name: 'Korean' }];
  assert.deepEqual(captionsOf({ subtitles: { ko: formats, live_chat: [{ ext: 'json' }] }, automatic_captions: { en: [], 'ko-orig': [] } }), {
    names: { ko: 'Korean' }, spoken: 'ko',
  });
  assert.equal(captionsOf({ subtitles: {}, automatic_captions: { 'ko-orig': [] } }), undefined);
});

test('자막 코드가 아닌 값은 거절한다', () => {
  for (const code of ['ko', 'zh-Hans', 'en-nP7-2PuUl7o']) assert.ok(isCaptionCode(code), code);
  for (const code of ['', 'all', 'live_chat', '-ko', '.*', 'ko,en', '--exec', 3, null]) assert.equal(isCaptionCode(code), false, String(code));
});
