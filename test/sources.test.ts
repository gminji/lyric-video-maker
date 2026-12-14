import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { lookupSong } from '../src/lib/sources.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

type Record = { id: number; trackName?: string; artistName?: string; duration?: number; syncedLyrics?: string; plainLyrics?: string };
function answer(records: Record[], songs: object[] = []) {
  globalThis.fetch = (async (input: string) =>
    Response.json(String(input).includes('itunes') ? { results: songs } : records.map((record) => ({ trackName: '노래', artistName: '가수', albumName: null, duration: 200, syncedLyrics: null, plainLyrics: null, ...record })))) as typeof fetch;
}
const find = (artist = '가수', title = '노래') => lookupSong({ artist, title }, 200, new AbortController().signal);

test('시간 있는 가사가 있으면 시간 없는 가사보다 먼저 고른다', async () => {
  answer([{ id: 1, plainLyrics: '하나\n둘' }, { id: 2, syncedLyrics: '[00:01.00]하나' }]);
  const found = await find();
  assert.equal(found.lyric?.id, 2);
  assert.deepEqual(found.plains.map((item) => item.id), [1]);
});

test('시간 없는 가사는 가장 잘 맞는 것을 고르고, 같은 글은 하나만 남긴다', async () => {
  answer([
    ...Array.from({ length: 19 }, (_, index) => ({ id: index + 1, duration: 203, plainLyrics: '다른 버전 ' + index })),
    { id: 50, plainLyrics: '맞는 글' },
    { id: 51, plainLyrics: '맞는 글' },
  ]);
  const found = await find();
  assert.equal(found.lyric, null);
  assert.equal(found.plain?.id, 50);
  assert.equal(found.plains.length, 20);
});

test('부를 줄이 없는 글은 가사로 보지 않는다', async () => {
  answer([{ id: 1, plainLyrics: '[Instrumental]' }]);
  const found = await find();
  assert.equal(found.plain, null);
  assert.deepEqual(found.plains, []);
});

test('느슨하게 맞은 시간 없는 가사는 표지 선택을 바꾸지 않는다', async () => {
  const song = (trackId: number, trackName: string, artistName: string, seconds: number) => ({ trackId, trackName, artistName, trackTimeMillis: seconds * 1000, artworkUrl100: 'https://x/' + trackId + '/100x100bb.jpg' });
  answer([{ id: 1, trackName: 'Blue Moon', artistName: 'IU', duration: 202, plainLyrics: 'la\nla' }], [song(1, 'Blue', 'Zico', 200), song(2, 'Blue Moon', 'IU', 202)]);
  assert.equal((await find('Zico', 'Blue')).track?.artist, 'Zico');
});
