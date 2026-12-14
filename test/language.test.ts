import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canRead, detectSong, languageOf, splitBilingual } from '../src/lib/language.ts';
import { chunk } from '../src/lib/translate.ts';

const song = (...texts: string[]) => detectSong(texts.map((text, time) => ({ time, text })));

test('노래의 언어를 알아낸다', () => {
  assert.equal(song('君の声が聞こえる', '夜空', 'Oh yeah', 'Let me go').main, 'ja');
  assert.equal(song('너의 목소리가 들려', 'Oh yeah', 'Let me go', 'Baby baby').main, 'ko');
  assert.equal(song('我听见你的声音', '夜空').main, 'zh');
  assert.equal(song('I was walking alone', 'Under the moon').main, 'en');
  assert.equal(song('Quiero caminar contigo por la calle', 'porque la noche es muy larga', 'y no puedo dormir sin tu amor', 'dime que me quieres').main, 'es');
  assert.equal(song().main, 'en');
});

test('한자만 있는 줄은 노래의 언어를 따른다', () => {
  assert.equal(languageOf('夜空', song('君の声', '夜空')), 'ja');
  assert.equal(languageOf('夜空', song('我听见', '夜空')), 'zh');
  assert.equal(languageOf('...', song('a')), null);
});

test('발음이 필요한 조합만 고른다', () => {
  assert.equal(canRead('ja', 'ko'), true);
  assert.equal(canRead('en', 'ko'), true);
  assert.equal(canRead('en', 'ja'), false);
  assert.equal(canRead('ko', 'ko'), false);
  assert.equal(canRead('fr', 'ko'), false);
});

test('원문과 번역이 함께 적힌 줄을 나눈다', () => {
  const languages = song('君の声が聞こえる\n너의 목소리가 들려', '夜の街\n밤거리');
  assert.equal(languages.main, 'ja');
  assert.deepEqual(splitBilingual('君の声が聞こえる\n너의 목소리가 들려', 'ko', languages), { original: '君の声が聞こえる', translation: '너의 목소리가 들려' });
  assert.deepEqual(splitBilingual('君の声', 'ko', languages), { original: '君の声' });
});

test('번역 요청을 크기 제한에 맞게 나눈다', () => {
  const lines = Array.from({ length: 30 }, (_, index) => '가나다라마바사아자차 ' + index);
  const chunks = chunk(lines);
  assert.deepEqual(chunks.flat(), lines);
  assert.ok(chunks.length > 1);
  for (const group of chunks) assert.ok(new TextEncoder().encode(group.join('\n')).length <= 480);
});
