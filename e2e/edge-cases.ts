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
/** 서버처럼 곡 정보를 소리 앞에 붙인다. */
const audioReply = async (meta: object) => {
  const head = Buffer.from(JSON.stringify(meta));
  return { contentType: 'audio/wav', headers: { 'x-meta-bytes': String(head.length) }, body: Buffer.concat([head, await readFile(beep)]) };
};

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
await page.getByRole('button', { name: '적용' }).click();
assert.match(await page.getByRole('alert').innerText(), /가사를 적어 주세요/);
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
  return route.fulfill(await audioReply(meta));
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
await page.route('**/api/youtube', async (route) => route.fulfill(await audioReply(video)));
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
assert.equal(await page.locator('.blank, .tap').count(), 1);
assert.match(await notice.innerText(), /자막이 너무 짧아/);
ok('제목만 적힌 짧은 자막은 자동으로 넣지 않는다');

video = { title: '[MV] 잔나비 - 주저하는 연인들을 위해 (Official)', captions: { names, spoken: 'ko' } };
await openVideo();
const matched = await version.inputValue();
assert.equal(asked.length, /^\d+$/.test(matched) ? 0 : 1);
assert.equal(await page.locator('.version option', { hasText: '유튜브 자막' }).count(), 3);
console.log('검색된 곡에서 고른 가사:', matched, '자막 요청', asked.length);
ok('맞는 가사를 찾으면 자막을 요청하지 않고 목록에만 보여 준다');

// 시간 없는 가사: 노래를 들으며 줄마다 눌러 맞춘다.
let timed = false;
await page.route('https://lrclib.net/**', (route) =>
  route.fulfill({
    json: timed ? [{ id: 10, trackName: 'another', artistName: 'someone', albumName: null, duration: 180, syncedLyrics: '[00:01.00]다른 곡', plainLyrics: null }] : [{ id: 9, trackName: 'zzqxv kkwjq', artistName: '아무개', albumName: null, duration: 20, syncedLyrics: null, plainLyrics: '[Verse]\n첫째 줄\n둘째 줄\n\n셋째 줄\n넷째 줄' }],
  }),
);
video = { title: '아무개 - zzqxv kkwjq', captions: { names: { en: 'English' } as typeof names, spoken: 'ko' } };
await openVideo();
const tap = page.locator('.tap');
const cues = () => page.locator('.lines .cue').allInnerTexts();
const clock = () => page.evaluate(() => document.querySelector('audio')!.currentTime);
const reach = (time: number) => page.waitForFunction((at) => document.querySelector('audio')!.currentTime >= at, time, { polling: 10 });
assert.match(await notice.innerText(), /시간 없는 가사를 가져왔습니다/);
assert.deepEqual(await page.locator('.lines .words').allInnerTexts(), ['첫째 줄', '둘째 줄', '셋째 줄', '넷째 줄']);
assert.equal(await page.getByRole('button', { name: '영상 만들기' }).isDisabled(), true);
ok('자막도 없으면 시간 없는 가사를 놓고 시간 맞추기를 연다');

await page.keyboard.press('Space');
const pressed: number[] = [];
for (const time of [1, 2.5]) {
  await reach(time);
  pressed.push(await clock());
  await page.keyboard.press('Space');
}
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(outDir, 'tapping.png') });
await reach(3.5);
await page.getByRole('button', { name: '간주 시작' }).click();
await reach(4.5);
pressed.push(await clock());
// 간주 단추에 초점이 남아 있어도 스페이스바는 다음 줄을 찍어야 한다.
await page.keyboard.press('Space');
assert.deepEqual(await page.locator('.lines .words').allInnerTexts(), ['첫째 줄', '둘째 줄', '(간주)', '셋째 줄', '넷째 줄']);
ok('스페이스바와 간주 단추로 시간을 적는다');

await page.getByRole('button', { name: '한 줄 되돌리기' }).click();
assert.ok((await clock()) < 3);
assert.equal((await cues()).filter((cue) => cue === '–').length, 2);
await page.keyboard.press('Space');
assert.equal((await cues()).filter((cue) => cue === '–').length, 2);
ok('한 줄 되돌리면 조금 앞부터 다시 들려주고, 이미 맞춘 구간에서 누른 것은 무시한다');

// 글꼴을 마우스로 고른 뒤에도, 글상자가 열려 있을 때는 빼고, 스페이스바는 줄을 찍는다.
await page.getByRole('button', { name: '가사 고치기' }).click();
assert.equal(await page.locator('#draft').evaluate((element) => element === document.activeElement), true);
await page.locator('#draft').press('End');
await page.keyboard.type('!');
let warned = '';
page.once('dialog', (dialog) => {
  warned = dialog.message();
  void dialog.dismiss();
});
await page.getByRole('button', { name: '다른 노래' }).click();
assert.match(warned, /사라집니다/);
assert.equal(await page.locator('#draft').count(), 1);
await reach(4.6);
await page.keyboard.press('Space');
page.once('dialog', (dialog) => void dialog.accept());
await page.getByRole('button', { name: '닫기' }).click();
assert.equal((await cues()).filter((cue) => cue === '–').length, 2);
await page.getByLabel('명조').check();
await page.keyboard.press('Space');
assert.equal((await cues()).filter((cue) => cue === '–').length, 1);
await page.getByRole('button', { name: '한 줄 되돌리기' }).click();
await tap.focus();
await page.keyboard.press('Tab');
// 탭 키로 고른 '한 줄 되돌리기'는 스페이스바로 눌려, 간주가 지워진다.
await page.keyboard.press('Space');
assert.deepEqual(await page.locator('.lines .words').allInnerTexts(), ['첫째 줄', '둘째 줄', '셋째 줄', '넷째 줄']);
await reach(3.5);
await page.getByRole('button', { name: '간주 시작' }).click();
ok('스페이스바가 초점에 따라 알맞게 움직인다');

await reach(4.8);
const box = (await tap.boundingBox())!;
pressed[2] = await clock();
await page.mouse.click(box.x + 40, box.y + 40);
assert.equal((await cues()).filter((cue) => cue === '–').length, 1);
await page.getByRole('button', { name: '가사 고치기' }).click();
await page.locator('#draft').fill('첫째 줄\n둘째 줄\n셋째 줄\n바꾼 넷째 줄\n다섯째 줄');
await page.getByRole('button', { name: '적용' }).click();
assert.equal((await cues()).filter((cue) => cue === '–').length, 2);
await reach(6);
await tap.focus();
pressed.push(await clock());
await page.keyboard.down('NumpadEnter');
await page.waitForTimeout(100);
await page.keyboard.down('NumpadEnter');
await page.keyboard.up('NumpadEnter');
assert.equal((await cues()).filter((cue) => cue === '–').length, 1);
await page.getByRole('button', { name: '맞춘 4줄만 적용' }).click();
ok('누르는 칸은 마우스와 엔터 키로도 되고, 글을 고쳐도 맞춘 시간이 남는다');

assert.equal(await tap.count(), 0);
assert.equal(await page.locator('.lines li').count(), 5);
await page.getByRole('button', { name: '가사 고치기' }).click();
const written = (await page.locator('#draft').inputValue()).split('\n');
console.log(written.join(' '), '누른 시각', pressed.map((time) => time.toFixed(2)).join(' '));
const marked = written.filter((line) => !line.endsWith(']')).map((line) => Number(line.slice(4, 9)));
marked.forEach((time, index) => assert.ok(Math.abs(time - pressed[index]) < 0.15, index + '번째 줄 ' + time + ' / ' + pressed[index]));
await page.getByRole('button', { name: '닫기' }).click();
ok('누른 시각이 0.15초 안에서 그대로 적힌다');

await page.getByRole('button', { name: '가사 0.1초 늦게' }).click();
await page.getByRole('button', { name: '시간 다시 맞추기' }).click();
assert.match((await tap.innerText()), /재생하세요/);
assert.equal((await cues()).includes('–'), false);
await page.locator('.lines li').nth(3).hover();
await page.locator('.lines li').nth(3).getByRole('button', { name: '여기부터 다시' }).click();
assert.equal((await cues()).filter((cue) => cue === '–').length, 2);
page.once('dialog', (dialog) => {
  warned = dialog.message();
  void dialog.dismiss();
});
await page.getByRole('button', { name: /줄만 적용$/ }).click();
assert.match(warned, /아직 맞추지 않은 2줄은 사라집니다/);
page.once('dialog', (dialog) => void dialog.dismiss());
await page.getByRole('button', { name: '닫기' }).click();
assert.equal(await tap.count(), 1);
page.once('dialog', (dialog) => void dialog.accept());
await page.getByRole('button', { name: '닫기' }).click();
assert.equal(await page.locator('.lines li').count(), 5);
assert.equal(await page.locator('.sync output').innerText(), '0.10초 늦게');
ok('다시 맞추다 그만두면 묻고, 쓰던 가사와 싱크로 돌아간다');

timed = true;
await page.getByRole('button', { name: '이 이름으로 다시 찾기' }).click();
await page.getByText('쓰던 가사는 그대로 두었습니다.').waitFor();
assert.equal(await page.locator('.lines li').count(), 5);
for (const leave of [() => version.selectOption('10'), () => page.getByRole('button', { name: '다른 노래' }).click()]) {
  let asked = '';
  page.once('dialog', (dialog) => {
    asked = dialog.message();
    void dialog.dismiss();
  });
  await leave();
  assert.match(asked, /직접 맞추거나 고친 가사가 사라집니다/);
  assert.equal(await page.locator('.lines li').count(), 5);
}
ok('직접 맞춘 가사는 다시 찾거나, 버전을 바꾸거나, 나갈 때 조용히 사라지지 않는다');

await page.evaluate(() => (document.activeElement as HTMLElement).blur());
await page.keyboard.press('Space');
await page.waitForTimeout(300);
await page.keyboard.press('Space');
assert.equal(await page.evaluate(() => document.querySelector('audio')!.paused), true);
const tapped = page.waitForEvent('download', { timeout: 120_000 });
await page.getByRole('button', { name: '영상 만들기' }).click();
await (await tapped).saveAs(path.join(outDir, 'tapped.mp4'));
ok('직접 맞춘 가사로 영상을 만든다');

// 웹에서 가사 찾기: 새 탭에 검색을 열고, 이 화면에는 붙여넣을 칸을 연다.
await page.context().route('https://www.google.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>검색</title>' }));
const search = page.getByRole('link', { name: '웹에서 가사 찾기' });
const openSearch = async () => {
  const opening = page.context().waitForEvent('page');
  await search.click();
  const tab = await opening;
  await tab.waitForURL('https://www.google.com/search?*');
  const words = new URL(tab.url()).searchParams.get('q');
  await tab.close();
  assert.equal(await page.locator('#draft').inputValue(), '');
  assert.equal(await page.locator('#draft').evaluate((element) => element === document.activeElement), true);
  return words;
};
assert.equal(await openSearch(), '아무개 zzqxv kkwjq 가사');
await page.locator('#draft').fill('버릴 글');
page.once('dialog', (dialog) => void dialog.dismiss());
await page.getByRole('button', { name: '닫기' }).click();
assert.equal(await page.locator('#draft').inputValue(), '버릴 글');
await page.locator('#draft').fill('[00:01.00]새 첫 줄\n[00:02.00]새 둘째 줄');
page.once('dialog', (dialog) => void dialog.dismiss());
await page.getByRole('button', { name: '적용' }).click();
assert.equal(await page.locator('#draft').count(), 1);
page.once('dialog', (dialog) => void dialog.accept());
await page.getByRole('button', { name: '적용' }).click();
assert.deepEqual(await page.locator('.lines .words').allInnerTexts(), ['새 첫 줄', '새 둘째 줄']);
assert.equal(await page.locator('.sync output').innerText(), '싱크 그대로');
await openSearch();
await page.locator('#draft').fill('다른 첫 줄\n다른 둘째 줄');
await page.getByRole('button', { name: '적용' }).click();
await page.keyboard.press('Space');
await reach(0.5);
await page.keyboard.press('Space');
for (const answer of ['dismiss', 'accept'] as const) {
  page.once('dialog', (dialog) => void dialog[answer]());
  await page.getByRole('button', { name: '맞춘 1줄만 적용' }).click();
  assert.equal(await tap.count(), answer === 'dismiss' ? 1 : 0);
}
assert.deepEqual(await page.locator('.lines .words').allInnerTexts(), ['다른 첫 줄']);
ok('웹에서 찾은 가사로 바꾸기 전에, 직접 맞춘 가사가 사라진다고 묻는다');

// 영상 설명란: 자막도 시간 없는 가사도 없을 때 쓴다.
await page.unroute('https://lrclib.net/**');
await page.route('https://lrclib.net/**', (route) => route.fulfill({ json: [] }));
const described = { title: 'zzqxv kkwjq', description: '새 노래입니다.\n\n[가사]\n첫째 줄\n둘째 줄\n\n셋째 줄\n넷째 줄\n\nInstagram\nhttps://example.com/a' };
video = described as unknown as typeof video;
await openVideo();
assert.match(await notice.innerText(), /영상 설명란에 적힌 글을 가져왔습니다/);
assert.deepEqual(await page.locator('.lines .words').allInnerTexts(), ['첫째 줄', '둘째 줄', '셋째 줄', '넷째 줄']);
await page.screenshot({ path: path.join(outDir, 'described.png') });
await page.getByRole('button', { name: '닫기' }).click();
await page.locator('.blank').waitFor();
await page.screenshot({ path: path.join(outDir, 'websearch.png') });
await version.selectOption({ label: '시간 없음 · 유튜브 영상 설명란' });
assert.equal(await tap.count(), 1);
await page.getByRole('button', { name: '닫기' }).click();
ok('영상 설명란의 가사로 시간 맞추기를 열고, 닫은 뒤에도 다시 고를 수 있다');

assert.equal(await openSearch(), 'zzqxv kkwjq lyrics');
await page.screenshot({ path: path.join(outDir, 'paste.png') });
await page.locator('#draft').fill('하나\n\u{200b}\n둘\n셋');
await page.getByRole('button', { name: '적용' }).click();
assert.deepEqual(await page.locator('.lines .words').allInnerTexts(), ['하나', '둘', '셋']);
ok('웹에서 찾은 시간 없는 가사를 붙여넣으면 시간 맞추기로 이어진다');

assert.deepEqual(crashes, []);
await browser.close();
