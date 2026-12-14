import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isConfident, rank, reference, similarity, widen, type LyricsCandidate, type Track } from '../src/lib/match.ts';

const lyric = (id: number, artist: string, title: string, duration: number): LyricsCandidate => ({
  id, artist, title, duration, album: '', lrc: '',
});

test('길이가 가장 가까운 버전을 먼저 고른다', () => {
  const ref = reference({ artist: 'IU', title: 'Through the Night' }, 253);
  const ranked = rank([lyric(1, 'IU', 'Through the Night', 283), lyric(2, 'IU', 'Through the Night', 254)], ref);
  assert.equal(ranked[0].id, 2);
});

test('길이만 같은 다른 곡보다 이름이 맞는 곡을 고른다', () => {
  const ref = reference({ artist: '잔나비', title: '주저하는 연인들을 위해' }, 270);
  const ranked = rank([lyric(1, '다른가수', '다른노래', 270), lyric(2, '잔나비', '주저하는 연인들을 위해', 264)], ref);
  assert.equal(ranked[0].id, 2);
  assert.equal(isConfident(lyric(1, '다른가수', '다른노래', 270), ref), false);
});

test('찾은 곡 정보로 이름을 넓히면 표기 언어가 달라도 같은 곡으로 본다', () => {
  const ref = reference({ artist: '아이유', title: '밤편지' }, 253);
  const english = lyric(1, 'IU', 'Through the Night', 253);
  assert.equal(isConfident(english, ref), false);
  const track: Track = { id: 1, title: 'Through the Night', artist: 'IU', album: '', duration: 253, cover: '', aliases: [] };
  assert.equal(isConfident(english, widen(ref, track)), true);
});

test('유사도는 대소문자와 기호를 무시한다', () => {
  assert.equal(similarity('SPOT!', 'spot'), 1);
  assert.equal(similarity('', 'a'), 0);
  assert.ok(similarity('Yellow', 'Hello') < 0.8);
});

test('다른 나라 스토어의 제목으로도 같은 곡을 알아본다', () => {
  const ref = reference({ artist: 'YOASOBI', title: 'アイドル' }, 225);
  const track = (id: number, title: string, duration: number, aliases: string[] = []): Track => ({
    id, title, duration, aliases, artist: 'YOASOBI', album: '', cover: '',
  });
  const ranked = rank([track(1, '三原色', 224), track(2, 'Idol', 213, ['アイドル'])], ref);
  assert.equal(ranked[0].id, 2);
});
