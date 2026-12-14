import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as kuromoji from '@patdx/kuromoji';
import NodeDictionaryLoader from '@patdx/kuromoji/node';
import { dictionary } from 'cmu-pronouncing-dictionary';
import { pinyinToHangul } from '../src/lib/reading/chinese.ts';
import { readEnglish } from '../src/lib/reading/english.ts';
import { kanaToHangul, readJapanese } from '../src/lib/reading/japanese.ts';

test('가나를 한글로 옮긴다', () => {
  const cases = { キミノコエ: '키미노코에', キョー: '쿄오', ガッコー: '갓코오', サンポ: '삼포', リンゴ: '링고', ホント: '혼토', ファイト: '파이토', シャシン: '샤신', コーヒー: '코오히이', ヴァイオリン: '바이오린' };
  for (const [kana, hangul] of Object.entries(cases)) assert.equal(kanaToHangul(kana), hangul, kana);
});

test('일본어 문장을 읽는 소리대로 옮긴다', async () => {
  const tokenizer = await new kuromoji.TokenizerBuilder({ loader: new NodeDictionaryLoader({ dic_path: 'node_modules/@patdx/kuromoji/dict/' }) }).build();
  assert.equal(readJapanese(tokenizer, '君の声が聞こえる', 'hangul'), '키미노 코에가 키코에루');
  assert.equal(readJapanese(tokenizer, '私は東京へ行く', 'hangul'), '와타시와 토오쿄오에 이쿠');
  assert.equal(readJapanese(tokenizer, '二人で一人の身体', 'hangul'), '후타리데 히토리노 카라다');
  assert.equal(readJapanese(tokenizer, '君の声が聞こえる', 'latin'), 'kimino koega kikoeru');
});

test('영어를 한글로 옮긴다', () => {
  const cases = {
    'Hello': '헐로우', 'blue sky': '블루 스카이', 'I miss you': '아이 미스 유', 'night lights': '나이트 라이츠', 'stop': '스탑', 'music': '뮤직',
    'thank': '생크', 'street': '스트리트', 'shine': '샤인', "I'm walkin'": '아임 워킹', 'quick': '퀵', 'all alone': '올 얼론', 'apply': '어플라이', 'hearts': '하츠',
    'every little thing': '에버리 리털 싱', 'zzqxv!': 'zzqxv!',
  };
  for (const [word, hangul] of Object.entries(cases)) assert.equal(readEnglish(dictionary, word), hangul, word);
});

test('병음을 한글로 옮긴다', () => {
  const cases = { ni: '니', hao: '하오', wo: '워', ai: '아이', xiang: '샹', jia: '자', jian: '젠', qu: '취', xue: '쉐', zhong: '중', guo: '궈', shi: '스', yue: '웨', liang: '량', lü: '뤼', er: '얼', zi: '쯔' };
  for (const [pinyin, hangul] of Object.entries(cases)) assert.equal(pinyinToHangul(pinyin), hangul, pinyin);
});
