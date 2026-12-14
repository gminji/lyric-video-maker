import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markLine, markPause, nextIndex, redoFrom, replaceTexts, splitPlain, tapPlain, tapTimed, type Tapping } from '../src/lib/tapping.ts';

const times = ({ marks }: Tapping) => marks.map(({ time, text }) => [time, text]);

test('시간 없는 가사를 부르는 줄로 나눈다', () => {
  assert.deepEqual(splitPlain('[Verse 1]\r\n  첫  줄 \n\n둘째 줄\n(Oh oh)\n[00:12]'), ['첫 줄', '둘째 줄', '(Oh oh)']);
  assert.deepEqual(splitPlain(' \n\n'), []);
});

test('누른 시각을 줄마다 차례로 적는다', () => {
  let state = tapPlain('하나\n둘\n셋');
  state = markPause(state, 0.5);
  assert.deepEqual(times(state), []);
  state = markLine(state, 1.2345);
  state = markPause(state, 3);
  state = markPause(state, 3.5);
  state = markLine(state, 5);
  assert.deepEqual(times(state), [[1.23, '하나'], [3, ''], [5, '둘']]);
  assert.equal(nextIndex(state), 2);
  state = markLine(state, 6);
  assert.equal(markLine(state, 7), state);
  assert.deepEqual(times(markPause(state, 8)).at(-1), [8, '']);
});

test('이미 맞춘 구간을 다시 듣는 중에 누르면 무시한다', () => {
  const state = markLine(markLine(tapPlain('하나\n둘\n셋'), 1), 5);
  assert.equal(markLine(state, 3), state);
  assert.equal(markLine(state, 5), state);
  assert.equal(markPause(state, 4), state);
  assert.deepEqual(times(markLine(redoFrom(state, 1), 3)), [[1, '하나'], [3, '둘']]);
});

test('있던 가사를 다시 맞출 때 싱크 조정을 시간에 합친다', () => {
  const state = tapTimed([{ time: 0.2, text: '하나' }, { time: 3, text: '' }, { time: 5, text: '둘' }], -0.5);
  assert.deepEqual(times(state), [[0, '하나'], [2.5, ''], [4.5, '둘']]);
  assert.deepEqual(state.texts, ['하나', '둘']);
  assert.equal(nextIndex(state), 2);
});

test('글을 고쳐도 맞춘 시간을 지키고, 다시 맞춰야 하는 줄 수를 알린다', () => {
  let state = tapPlain('하나\n둘\n셋\n넷');
  state = markLine(markLine(markPause(markLine(state, 1), 2), 3), 4);
  const edit = (source: string) => {
    const { tapping, lost } = replaceTexts(state, source);
    return [times(tapping), lost, tapping.texts.length];
  };
  // 낱말 고치기
  assert.deepEqual(edit('하나!\n둘\n셋\n넷'), [[[1, '하나!'], [2, ''], [3, '둘'], [4, '셋']], 0, 4]);
  // 줄 지우기
  assert.deepEqual(edit('하나\n셋\n넷'), [[[1, '하나'], [2, ''], [4, '셋']], 0, 3]);
  assert.deepEqual(edit('둘\n셋\n넷'), [[[3, '둘'], [4, '셋']], 0, 3]);
  assert.deepEqual(edit('하나'), [[[1, '하나'], [2, '']], 0, 1]);
  // 아직 안 맞춘 곳에 끼워 넣기
  assert.deepEqual(edit('하나\n둘\n셋\n새 줄\n넷'), [times(state), 0, 5]);
  // 맞춘 곳에 끼워 넣기
  assert.deepEqual(edit('하나\n새 줄\n둘\n셋\n넷'), [[[1, '하나'], [2, '']], 2, 5]);
  assert.deepEqual(edit('영\n하나\n둘\n셋\n넷'), [[], 3, 5]);
});

test('여러 군데를 함께 고쳐도 시간이 다른 줄로 밀리지 않는다', () => {
  const names = ['바람이 불어', '꽃잎이 지고', '너를 부른다', '밤이 깊어도', '잠들지 못해', '다시 또 봄이'];
  const state = names.reduce((before, _, index) => markLine(before, (index + 1) * 10), tapPlain(names.join('\n')));
  const edit = (texts: string[]) => {
    const { tapping, lost } = replaceTexts(state, texts.join('\n'));
    return [tapping.marks.map((mark) => mark.time), lost];
  };
  const [a, b, c, d, e, f] = names;
  assert.deepEqual(edit([a, c, d, f]), [[10, 30, 40, 60], 0]);
  assert.deepEqual(edit([a, c, d, e, '다시 또 봄이 와']), [[10, 30, 40, 50, 60], 0]);
  assert.deepEqual(edit([a, '꽃잎이 지면', '너를 부르네', d, e, f]), [[10, 20, 30, 40, 50, 60], 0]);
  assert.deepEqual(edit([a, b, '아무도 없는 곳', c, d, e, '다시 또 봄이 와']), [[10, 20], 4]);
  // 줄을 지우면서 바로 다음 줄의 낱말을 고침
  assert.deepEqual(edit([a, '너를 부르네', d, e, f]), [[10, 30, 40, 50, 60], 0]);
  // 전혀 다른 글로 바꾸면 맞춘 시간을 모두 잃는다고 알린다
  assert.deepEqual(edit(['전혀', '다른 노래']), [[], 6]);
});

test('되풀이되는 소절이 있어도 지운 곳만 빠진다', () => {
  const source = ['가자', '라라라', '라라라', '멈춰', '라라라', '라라라'];
  const state = source.reduce((before, _, index) => markLine(before, index + 1), tapPlain(source.join('\n')));
  const { tapping, lost } = replaceTexts(state, '가자\n라라라\n라라라\n멈춰\n라라라');
  assert.deepEqual([tapping.marks.slice(0, 4).map((mark) => mark.time), tapping.marks.length, lost], [[1, 2, 3, 4], 5, 0]);
});

test('첫 줄 앞의 간주와 지운 줄 둘레의 간주를 정리한다', () => {
  const state = tapTimed([{ time: 0, text: '' }, { time: 1, text: '하나' }, { time: 2, text: '' }, { time: 3, text: '둘' }, { time: 4, text: '' }, { time: 5, text: '셋' }], 0);
  assert.deepEqual(times(replaceTexts(state, '하나\n셋').tapping), [[0, ''], [1, '하나'], [2, ''], [5, '셋']]);
  assert.deepEqual(times(replaceTexts(state, '하나\n둘\n셋').tapping), times(state));
});

test('다른 가사로 통째로 바꾸면 맞춘 시간을 모두 잃는다고 알린다', () => {
  const before = { texts: ['하나', '둘', '셋'], marks: [{ time: 1, text: '하나' }, { time: 2, text: '둘' }] };
  assert.deepEqual(replaceTexts(before, 'apple\nbanana\ncherry\ndates'), { tapping: { texts: ['apple', 'banana', 'cherry', 'dates'], marks: [] }, lost: 2 });
});
