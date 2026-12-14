import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeLineIndex, formatLrc, formatTime, parseLrc, untimedRows } from '../src/lib/lrc.ts';

test('시간 태그를 초로 바꾸고 시간순으로 정렬한다', () => {
  assert.deepEqual(parseLrc('[ti:제목]\n[00:12.50]둘째\n[00:01.2]첫째\r\n[01:02]셋째'), [
    { time: 1.2, text: '첫째' },
    { time: 12.5, text: '둘째' },
    { time: 62, text: '셋째' },
  ]);
});

test('반복 구간은 태그마다 한 줄씩 만든다', () => {
  assert.deepEqual(parseLrc('[00:10.00][00:50.00]후렴').map((line) => line.time), [10, 50]);
});

test('빈 줄은 간주로 남기고, 같은 시각의 번역은 한 줄로 합친다', () => {
  assert.deepEqual(parseLrc('[00:01.00]hello\n[00:01.00]안녕\n[00:05.00]'), [
    { time: 1, text: 'hello\n안녕' },
    { time: 5, text: '' },
  ]);
});

test('offset 태그와 단어별 태그를 처리한다', () => {
  assert.deepEqual(parseLrc('[offset:+500]\n[00:02.00]<00:02.00>별 <00:02.50>빛'), [{ time: 1.5, text: '별 빛' }]);
});

test('LRC로 내보낸 뒤 다시 읽어도 같다', () => {
  const lines = parseLrc('[00:01.00]hello\n[00:01.00]안녕\n[00:59.99]끝\n[12:05.30]');
  assert.deepEqual(parseLrc(formatLrc(lines)), lines);
});

test('시각 표시는 60초로 넘어가지 않는다', () => {
  assert.equal(formatTime(59.999), '1:00');
  assert.equal(formatTime(59.96, 1), '1:00.0');
  assert.equal(formatTime(5.04, 1), '0:05.0');
});

test('현재 줄 번호를 찾는다', () => {
  const lines = parseLrc('[00:01.00]a\n[00:02.00]b');
  assert.deepEqual([0, 1, 1.9, 2, 99].map((time) => activeLineIndex(lines, time)), [-1, 0, 0, 1, 1]);
  assert.equal(activeLineIndex([], 3), -1);
});

test('시간이 빠진 줄을 찾는다', () => {
  assert.deepEqual(untimedRows('[ar:가수]\n[00:01.00]하나\n\n 둘 \n[00:02.00]'), ['둘']);
  assert.deepEqual(untimedRows('[00:01.00]하나'), []);
  assert.deepEqual(untimedRows('[00:01.00]하나\n[민지] 둘\n[후렴]'), ['[민지] 둘']);
});

test('웹에서 복사한 글의 보이지 않는 글자는 없는 것으로 본다', () => {
  const pasted = '\u{200b}[00:01.00]하나\u{200b}\n\u{200b}\n\u{3164}\n\u{2800}\n[00:02.00]\u{200b}';
  assert.deepEqual(parseLrc(pasted), [{ time: 1, text: '하나' }, { time: 2, text: '' }]);
  assert.deepEqual(untimedRows(pasted), []);
});
