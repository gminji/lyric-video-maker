// 예외 상황 확인: 잘못된 파일, 가사 없는 곡, 직접 붙여넣기, 싱크 맞춤, 취소, 유튜브 응답 처리.
// 사용: node e2e/edge-cases.ts <20초 시험음> <주소> <결과 폴더>
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const [beep, base, outDir] = process.argv.slice(2);
await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })).newPage();
const crashes: string[] = [];
page.on('pageerror', (error) => crashes.push(error.message));
const ok = (name: string) => console.log('통과: ' + name);

await page.goto(base);
await page.setInputFiles('input[type=file]', { name: '가짜.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not audio') });
await page.getByRole('alert').waitFor();
assert.match(await page.getByRole('alert').innerText(), /재생할 수 없는 파일/);
ok('잘못된 파일은 이유를 알려 준다');

await page.setInputFiles('input[type=file]', { name: 'zzqxv kkwjq.wav', mimeType: 'audio/wav', buffer: await readFile(beep) });
await page.waitForSelector('.blank', { timeout: 60_000 });
await page.screenshot({ path: path.join(outDir, 'blank.png') });
ok('가사를 못 찾으면 빈 화면 대신 안내를 보여 준다');

await page.getByRole('button', { name: '가사 직접 넣기' }).click();
await page.locator('#draft').fill('시간 없는 가사');
await page.getByRole('button', { name: '적용' }).click();
assert.match(await page.getByRole('alert').innerText(), /시간을 찾지 못했습니다/);
await page.locator('#draft').fill('[00:02.00]첫째 줄\n[00:05.00]아주 길어서 두 줄로 나뉘어야 하는 가사가 여기에 들어갑니다 정말로 길게\n[00:10.00]\n[00:15.00]마지막 줄');
await page.getByRole('button', { name: '적용' }).click();
assert.equal(await page.locator('.lines li').count(), 4);
ok('LRC 가사를 직접 붙여넣을 수 있다');

await page.evaluate(() => void (document.querySelector('audio')!.currentTime = 3.5));
await page.waitForTimeout(400);
await page.locator('.lines li').nth(0).hover();
await page.locator('.lines li').nth(0).locator('.align').click();
assert.equal(await page.locator('.sync output').innerText(), '1.50초 늦게');
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(outDir, 'aligned.png') });
ok('지금 위치에 가사 줄을 맞출 수 있다');

await page.getByRole('button', { name: '이 이름으로 다시 찾기' }).click();
await page.getByText('이 이름으로 시간이 있는 가사를 찾지 못했습니다.').waitFor({ timeout: 60_000 });
assert.equal(await page.locator('.lines li').count(), 4);
assert.equal(await page.locator('.sync output').innerText(), '1.50초 늦게');
ok('다시 찾기에 실패해도 직접 넣은 가사와 싱크를 지킨다');

await page.getByLabel('화질').selectOption('720');
await page.getByRole('button', { name: '영상 만들기' }).click();
await page.getByRole('button', { name: '취소' }).click();
await page.getByRole('button', { name: '영상 만들기' }).waitFor();
assert.equal(await page.locator('.desk[inert]').count(), 0);
ok('만드는 도중 취소할 수 있다');

const downloading = page.waitForEvent('download', { timeout: 120_000 });
await page.getByRole('button', { name: '영상 만들기' }).click();
await (await downloading).saveAs(path.join(outDir, 'beep.mp4'));
ok('취소한 뒤 다시 만들 수 있다');

await page.route('**/api/config', (route) => route.fulfill({ json: { youtube: { enabled: true } } }));
await page.route('**/api/youtube', async (route) => {
  if (route.request().postData()!.includes('bad')) return route.fulfill({ status: 400, json: { error: '유튜브 영상 주소가 아닙니다.' } });
  const meta = { title: '[MV] 잔나비 - 주저하는 연인들을 위해 (Official)', uploader: 'JANNABI' };
  return route.fulfill({ contentType: 'audio/wav', headers: { 'x-track-meta': encodeURIComponent(JSON.stringify(meta)) }, body: await readFile(beep) });
});
await page.goto(base);
await page.getByLabel('유튜브 주소').fill('bad');
await page.getByRole('button', { name: '가져오기' }).click();
assert.match(await page.getByRole('alert').innerText(), /유튜브 영상 주소가 아닙니다/);
await page.getByLabel('유튜브 주소').fill('https://youtu.be/aqz-KE-bpKQ');
await page.getByRole('button', { name: '가져오기' }).click();
await page.waitForSelector('.editor', { timeout: 60_000 });
assert.equal(await page.locator('.credit-title').inputValue(), '주저하는 연인들을 위해');
assert.ok((await page.locator('.version option').count()) > 0);
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(outDir, 'youtube.png') });
ok('유튜브 응답(모의)에서 곡을 찾아 편집 화면을 연다');

// 유튜브 자막: 가사 검색에 없는 곡일 때만 대신 넣는다.
await page.unroute('**/api/youtube');
const names = { en: 'English', ko: 'Korean', ja: 'Japanese' };
let video = { title: 'zzqxv kkwjq', captions: { names, spoken: 'ko' } };
await page.route('**/api/youtube', async (route) =>
  route.fulfill({ contentType: 'audio/wav', headers: { 'x-track-meta': encodeURIComponent(JSON.stringify(video)) }, body: await readFile(beep) }),
);
const asked: string[] = [];
await page.route('**/api/captions', (route) => {
  const { language } = route.request().postDataJSON() as { language: string };
  asked.push(language);
  if (language === 'ja') return route.fulfill({ status: 502, json: { error: '자막 서버 오류' } });
  const texts = language === 'ko' ? ['첫째 줄', '둘째 줄', '셋째 줄', '넷째 줄'] : ['Only a title'];
  const events = texts.map((utf8, index) => ({ tStartMs: 1000 + index * 3000, dDurationMs: 3000, segs: [{ utf8 }] }));
  return route.fulfill({ json: { events } });
});
const openVideo = async () => {
  asked.length = 0;
  await page.goto(base);
  await page.getByLabel('유튜브 주소').fill('https://youtu.be/aqz-KE-bpKQ');
  await page.getByRole('button', { name: '가져오기' }).click();
  await page.waitForSelector('.editor', { timeout: 60_000 });
};
const version = page.locator('.version select');
const notice = page.locator('.sheet-notice').first();

await openVideo();
assert.deepEqual(asked, ['ko']);
assert.equal(await page.locator('.lines li').count(), 5);
assert.equal(await version.inputValue(), 'ko');
assert.match(await notice.innerText(), /유튜브 영상에 달린 자막\(한국어\)을 넣었습니다\.$/);
await page.screenshot({ path: path.join(outDir, 'captions.png') });
ok('가사 검색에 없으면 유튜브 자막을 넣는다');

await version.selectOption('en');
await page.getByText('Only a title').first().waitFor();
assert.equal(await version.inputValue(), 'en');
await version.selectOption('ja');
await page.getByText('자막 서버 오류').waitFor();
assert.equal(await version.inputValue(), 'en');
assert.match(await page.locator('.lines .words').first().innerText(), /Only a title/);
ok('자막 언어를 바꿀 수 있고, 실패하면 쓰던 가사를 지킨다');

await page.getByRole('button', { name: '이 이름으로 다시 찾기' }).click();
await page.getByText('이 이름으로 시간이 있는 가사를 찾지 못했습니다.').waitFor({ timeout: 60_000 });
assert.equal(await version.inputValue(), 'en');
ok('다시 찾기에 실패해도 자막을 지킨다');

video = { title: 'zzqxv kkwjq', captions: { names: { en: 'English' } as typeof names, spoken: 'ko' } };
await openVideo();
assert.equal(await page.locator('.blank').count(), 1);
assert.match(await notice.innerText(), /자막이 너무 짧아/);
ok('제목만 적힌 짧은 자막은 자동으로 넣지 않는다');

video = { title: '[MV] 잔나비 - 주저하는 연인들을 위해 (Official)', captions: { names, spoken: 'ko' } };
await openVideo();
const matched = await version.inputValue();
assert.equal(asked.length, /^\d+$/.test(matched) ? 0 : 1);
assert.equal(await page.locator('.version option', { hasText: '유튜브 자막' }).count(), 3);
console.log('검색된 곡에서 고른 가사:', matched, '자막 요청', asked.length);
ok('맞는 가사를 찾으면 자막을 요청하지 않고 목록에만 보여 준다');

assert.deepEqual(crashes, []);
await browser.close();
