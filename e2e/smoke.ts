// 실제 Edge 브라우저로 업로드 → 자동 검색 → 편집 → MP4 내보내기를 끝까지 확인한다.
// 사용: node e2e/smoke.ts <음원 파일> <주소> <결과 폴더>
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const [audioFile, base, outDir] = process.argv.slice(2);
await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
const problems: string[] = [];
page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
page.on('pageerror', (error) => problems.push('pageerror: ' + error.message));
const shot = (name: string) => page.screenshot({ path: path.join(outDir, name + '.png') });

await page.goto(base);
await page.waitForFunction(() => document.fonts.status === 'loaded');
await shot('1-intake');

await page.setInputFiles('input[type=file]', audioFile);
await page.waitForSelector('.editor', { timeout: 60_000 });
await page.waitForTimeout(3000);
const summary = await page.evaluate(() => ({
  title: document.querySelector<HTMLInputElement>('.credit-title')!.value,
  artist: document.querySelectorAll<HTMLInputElement>('.credits input')[1].value,
  version: document.querySelector<HTMLSelectElement>('.version select')?.selectedOptions[0].textContent,
  versions: document.querySelectorAll('.version option').length,
  lines: document.querySelectorAll('.lines li').length,
  covers: document.querySelectorAll('.cover img').length,
  notice: document.querySelector('.sheet-notice')?.textContent ?? null,
}));
console.log(JSON.stringify(summary, null, 2));
await shot('2-editor');

const third = page.locator('.lines .line').nth(4);
if (await third.count()) await third.click();
await page.waitForTimeout(700);
await page.getByLabel('표지 오른쪽').check();
await page.getByLabel('명조').check();
await page.waitForTimeout(1500);
await shot('3-right-serif');
await page.getByLabel('표지 왼쪽').check();
await page.getByLabel('고딕').check();
await page.waitForTimeout(600);

const startedAt = Date.now();
const downloading = page.waitForEvent('download', { timeout: 570_000 });
await page.getByRole('button', { name: '영상 만들기' }).click();
await page.waitForTimeout(4000);
await shot('4-export');
const download = await Promise.race([
  downloading,
  page.waitForSelector('.bar .button.primary', { timeout: 570_000 }).then(async () => {
    await page.waitForTimeout(3000);
    return null;
  }),
]);
if (!download) throw new Error('내보내기 실패: ' + (await page.locator('.sheet-notice').allTextContents()).join(' / ') + '\n' + problems.join('\n'));
const file = path.join(outDir, 'result.mp4');
await download.saveAs(file);
console.log('다운로드: ' + download.suggestedFilename() + ', ' + ((Date.now() - startedAt) / 1000).toFixed(1) + '초');
await shot('5-done');
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(500);
await shot('6-mobile');
console.log('콘솔 오류: ' + (problems.length ? problems.join('\n') : '없음'));
await browser.close();
