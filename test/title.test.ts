import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildQueries, guessSong, lyricsSearchUrl, variants } from '../src/lib/title.ts';

const cases: [string, string | undefined, { artist: string; title: string }][] = [
  ['[MV] IU(아이유) _ Through the Night(밤편지)', '1theK (원더케이)', { artist: 'IU(아이유)', title: 'Through the Night(밤편지)' }],
  ["NewJeans (뉴진스) 'Ditto' Official MV (side A)", 'HYBE LABELS', { artist: 'NewJeans (뉴진스)', title: 'Ditto' }],
  ['Coldplay - Yellow (Official Video)', 'Coldplay', { artist: 'Coldplay', title: 'Yellow' }],
  ['Adele - Someone Like You (Official Music Video)', 'AdeleVEVO', { artist: 'Adele', title: 'Someone Like You' }],
  ['볼빨간사춘기 - 여행 [가사/Lyrics]', undefined, { artist: '볼빨간사춘기', title: '여행' }],
  ['YOASOBI「アイドル」 Official Music Video', 'Ayase / YOASOBI', { artist: 'YOASOBI', title: 'アイドル' }],
  ['아이유 - 밤편지.mp3', undefined, { artist: '아이유', title: '밤편지' }],
  ['03. 잔나비 - 주저하는 연인들을 위해.flac', undefined, { artist: '잔나비', title: '주저하는 연인들을 위해' }],
  ['밤편지.m4a', undefined, { artist: '', title: '밤편지' }],
  ['Yellow', 'Coldplay - Topic', { artist: 'Coldplay', title: 'Yellow' }],
  ["Guns N' Roses - Sweet Child O' Mine (Official Music Video)", undefined, { artist: "Guns N' Roses", title: "Sweet Child O' Mine" }],
  ['ZICO (지코) - SPOT! (feat. JENNIE) MV', undefined, { artist: 'ZICO (지코)', title: 'SPOT!' }],
  ["Rihanna - Don't Stop The Music", undefined, { artist: 'Rihanna', title: "Don't Stop The Music" }],
  ['Jonathan Coulton - Code Monkey [H.Q.]', 'I C', { artist: 'Jonathan Coulton', title: 'Code Monkey' }],
  ['99 Luftballons', 'NENA', { artist: 'NENA', title: '99 Luftballons' }],
];

for (const [title, uploader, expected] of cases) {
  test('제목 분석: ' + title, () => assert.deepEqual(guessSong({ title, uploader }), expected));
}

test('곡 태그가 있으면 제목 대신 태그를 쓴다', () => {
  assert.deepEqual(guessSong({ title: 'abc', track: '밤편지', artist: '아이유', uploader: 'x' }), { artist: '아이유', title: '밤편지' });
});

test('곡 태그의 제목은 자르지 않는다', () => {
  assert.equal(guessSong({ title: 'x', track: "Don't Stop the Music", artist: 'Rihanna' }).title, "Don't Stop the Music");
  assert.equal(guessSong({ title: 'x', track: 'Video Killed the Radio Star (Official Audio)', artist: 'a' }).title, 'Video Killed the Radio Star');
});

test('병기된 이름을 나눈다', () => {
  assert.deepEqual(variants('IU(아이유)'), ['IU', '아이유']);
  assert.deepEqual(variants('Ditto'), ['Ditto']);
  assert.deepEqual(variants(''), []);
});

test('검색어는 같은 표기끼리 먼저 묶는다', () => {
  assert.deepEqual(buildQueries({ artist: 'IU(아이유)', title: 'Through the Night(밤편지)' }), [
    'IU Through the Night',
    '아이유 밤편지',
    'IU 밤편지',
    '아이유 Through the Night',
  ]);
  assert.deepEqual(buildQueries({ artist: '', title: '밤편지' }), ['밤편지']);
});

test('웹 검색 주소는 노래 이름의 글자에 맞는 말로 가사를 찾는다', () => {
  const words = (artist: string, title: string) => new URL(lyricsSearchUrl({ artist, title })).searchParams.get('q');
  assert.equal(words('IU(아이유)', 'Through the Night'), 'IU(아이유) Through the Night 가사');
  assert.equal(words('米津玄師', 'Lemon'), '米津玄師 Lemon 歌詞');
  assert.equal(words('', 'Q&A #1'), 'Q&A #1 lyrics');
});
