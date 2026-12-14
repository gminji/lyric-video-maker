// 외국어 가사의 발음·번역 표시와 수정, 유튜브 링크(선택)를 확인한다.
// 사용: node e2e/foreign.ts <20초 시험음> <주소> <결과 폴더> [유튜브 주소]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const [beep, base, outDir, link] = process.argv.slice(2);
await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })).newPage();
const crashes: string[] = [];
page.on('pageerror', (error) => crashes.push(error.message));
page.on('console', (message) => message.type() === 'error' && crashes.push(message.text()));
const ok = (name: string) => console.log('통과: ' + name);
const shot = (name: string) => page.screenshot({ path: path.join(outDir, name + '.png') });
const ready = () => page.locator('.bar .button.primary:not([disabled])').waitFor({ timeout: 90_000 });
const words = (index: number) => page.locator('.lines .words').nth(index).innerText();

await page.goto(base);
await page.setInputFiles('input[type=file]', beep);
await page.waitForSelector('.blank', { timeout: 60_000 });
await page.getByRole('button', { name: '가사 직접 넣기' }).click();
await page.locator('#draft').fill(
  ['[00:01.00]夜の街を一人で歩いている', '[00:04.00]君の声が聞こえる', '[00:07.00]Oh, let me go', '[00:10.00]もう一度だけ会いたい', '[00:13.00]君の声が聞こえる', '[00:16.00]'].join('\n'),
);
await page.getByRole('button', { name: '적용' }).click();
await page.locator('.words .reading').first().waitFor({ timeout: 60_000 });
await ready();
for (let index = 0; index < 5; index++) console.log(JSON.stringify(await words(index)));
assert.match(await words(1), /키미노 코에가 키코에루/);
assert.match(await words(2), /렛 미 고/);
assert.match(await words(0), /밤/);
ok('일본어 가사에 한글 발음과 한국어 번역이 붙는다');
await page.locator('.lines .line').nth(1).click();
await page.waitForTimeout(700);
await shot('ja-ko');

await page.getByRole('button', { name: '번역 고치기' }).click();
const draft = page.locator('#draft');
await draft.fill((await draft.inputValue()).replace(/(\[00:04\.00\]).*/, '$1너의 목소리가 들려와'));
await page.getByRole('button', { name: '적용' }).click();
assert.match(await words(1), /너의 목소리가 들려와/);
assert.match(await words(4), /너의 목소리가 들려와/);
ok('번역을 고치면 반복되는 소절도 함께 바뀐다');

await page.getByRole('button', { name: '번역 고치기' }).click();
await draft.fill((await draft.inputValue()).replace(/(\[00:10\.00\]).*/, '$1한 번만 더 보고 싶어'));
await page.getByLabel('번역 언어').selectOption('en');
await ready();
await page.getByRole('button', { name: '적용' }).click();
assert.doesNotMatch(await words(3), /[가-힣]/);
await page.getByLabel('번역 언어').selectOption('ko');
assert.match(await words(3), /한 번만 더 보고 싶어/);
assert.match(await words(0), /밤/);
ok('고치는 도중 언어를 바꿔도 원래 언어에만 저장된다');

await page.getByLabel('발음', { exact: true }).uncheck();
assert.equal(await page.locator('.words .reading').count(), 0);
await page.getByLabel('발음', { exact: true }).check();
ok('발음을 끄고 켤 수 있다');

await page.getByLabel('번역 언어').selectOption('en');
await page.waitForTimeout(500);
await ready();
console.log(JSON.stringify(await words(1)), JSON.stringify(await words(2)));
assert.match(await words(1), /kimino koega kikoeru/);
assert.equal((await words(2)).trim(), 'Oh, let me go');
await shot('ja-en');
await page.getByLabel('번역 언어').selectOption('ko');
assert.match(await words(1), /너의 목소리가 들려와/);
ok('번역 언어를 바꾸면 발음 표기도 바뀌고, 되돌리면 고친 내용이 남아 있다');

await ready();
const downloading = page.waitForEvent('download', { timeout: 120_000 });
await page.waitForTimeout(500);
await page.getByRole('button', { name: '영상 만들기' }).click();
await (await downloading).saveAs(path.join(outDir, 'ja.mp4'));
ok('3단 가사가 든 영상을 만든다');

await page.route('https://api.mymemory.translated.net/**', (route) => route.fulfill({ status: 429, json: {} }));
await page.getByLabel('번역 언어').selectOption('es');
await page.getByText('오늘 쓸 수 있는 무료 번역을 다 썼습니다.').waitFor();
console.log('브라우저 번역기 단추:', await page.getByRole('button', { name: '브라우저 번역기로 번역' }).count());
await page.getByLabel('번역 언어').selectOption('ko');
await page.unroute('https://api.mymemory.translated.net/**');
crashes.length = 0;
ok('무료 번역 한도가 끝나면 알려 준다');

if (link) {
  await page.goto(base);
  await page.getByLabel('유튜브 주소').fill(link);
  await page.getByRole('button', { name: '가져오기' }).click();
  await page.waitForSelector('.editor', { timeout: 120_000 });
  await page.waitForTimeout(1500);
  await ready();
  console.log(await page.locator('.credit-title').inputValue(), '|', await page.locator('.version select').locator('option:checked').innerText().catch(() => '가사 없음'));
  console.log('가사 줄', await page.locator('.lines li').count(), '발음', await page.locator('.words .reading').count(), '번역', await page.locator('.words small:not(.reading)').count());
  console.log('안내:', await page.locator('.sheet-notice').allInnerTexts());
  if (await page.locator('.lines .line').count()) await page.locator('.lines .line').nth(6).click();
  await page.waitForTimeout(900);
  await shot('youtube-real');
  const real = page.waitForEvent('download', { timeout: 300_000 });
  await page.getByRole('button', { name: '영상 만들기' }).click();
  await (await real).saveAs(path.join(outDir, 'youtube.mp4'));
  ok('유튜브 링크로 영상을 만든다');
}
console.log('오류: ' + (crashes.join('\n') || '없음'));
await browser.close();
