import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { test } from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { clientKey, createApi, type ApiOptions } from '../server/api.ts';
import { explain, parseVideoId, runProcess } from '../server/youtube.ts';

const ID = 'aqz-KE-bpKQ';

test('유튜브 주소 형식에서 영상 ID를 꺼낸다', () => {
  for (const url of [
    'https://www.youtube.com/watch?v=' + ID,
    'https://youtu.be/' + ID + '?t=3',
    'https://music.youtube.com/watch?v=' + ID + '&list=abc',
    'https://m.youtube.com/shorts/' + ID,
    'youtube.com/watch?v=' + ID,
  ]) assert.equal(parseVideoId(url), ID, url);
});

test('유튜브가 아니거나 잘못된 주소는 거절한다', () => {
  for (const url of [
    '', 'hello', 'https://evil.com/watch?v=' + ID, 'https://youtube.com.evil.com/watch?v=' + ID,
    'https://www.youtube.com/watch?v=--exec', 'https://www.youtube.com/playlist?list=abc', 'file:///etc/passwd',
  ]) assert.equal(parseVideoId(url), null, url);
});

async function withApi(youtube: boolean, run: (base: string) => Promise<void>, extract?: ApiOptions['extract']) {
  const api = createApi({ youtube, extract });
  const server = createServer((request, response) => void api(request, response, () => response.writeHead(404).end()));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run('http://127.0.0.1:' + (server.address() as AddressInfo).port);
  } finally {
    server.close();
  }
}

test('유튜브 기능을 끄면 설정에 드러나고 요청을 거절한다', () =>
  withApi(false, async (base) => {
    const config = (await (await fetch(base + '/api/config')).json()) as { youtube: { enabled: boolean } };
    assert.equal(config.youtube.enabled, false);
    const response = await fetch(base + '/api/youtube', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://youtu.be/' + ID }),
    });
    assert.equal(response.status, 403);
  }));

test('곡 정보를 소리 앞에 붙여 보내고, 보낸 뒤 임시 파일을 정리한다', async (context) => {
  const folder = await mkdtemp(path.join(import.meta.dirname, 'tmp-'));
  context.after(() => rm(folder, { recursive: true, force: true }));
  const before = process.env.YTDLP_PATH;
  process.env.YTDLP_PATH = process.execPath;
  context.after(() => (before === undefined ? delete process.env.YTDLP_PATH : (process.env.YTDLP_PATH = before)));
  const sound = Buffer.from(Array.from({ length: 200_000 }, (_, index) => index % 251));
  const sent = path.join(folder, 'result.m4a');
  await writeFile(sent, sound);
  const meta = { title: '빗길 🌧', description: '첫째 줄\n둘째 줄\n'.repeat(400) };
  let finish = () => {};
  const disposed = new Promise<void>((resolve) => (finish = resolve));
  await withApi(true, async (base) => {
    const response = await fetch(base + '/api/youtube', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://youtu.be/' + ID }),
    });
    const body = Buffer.from(await response.arrayBuffer());
    const start = Number(response.headers.get('x-meta-bytes'));
    assert.equal(response.headers.get('content-type'), 'audio/mp4');
    assert.deepEqual(JSON.parse(body.subarray(0, start).toString('utf8')), meta);
    assert.ok(body.subarray(start).equals(sound));
  }, async () => ({ file: sent, mime: 'audio/mp4', meta, dispose: async () => finish() }));
  await disposed;
});

test('없는 API 주소는 404를 돌려준다', () =>
  withApi(false, async (base) => assert.equal((await fetch(base + '/api/nope')).status, 404)));

test('이상한 주소로 요청해도 서버가 꺼지지 않는다', () =>
  withApi(false, async (base) => {
    const { hostname, port } = new URL(base);
    for (const target of ['//', '/%', 'http://[', '/api/%zz']) {
      await new Promise<void>((resolve, reject) => {
        const socket = connect(Number(port), hostname, () => socket.write('GET ' + target + ' HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));
        socket.on('data', () => {}).on('close', () => resolve()).on('error', reject);
      });
    }
    assert.equal((await fetch(base + '/api/config')).status, 200);
  }));

test('yt-dlp 오류를 원인별로 안내한다', () => {
  const status = (line: string) => explain('WARNING: x\nERROR: [youtube] ' + ID + ': ' + line).status;
  assert.equal(status('Sign in to confirm your age. This video may be inappropriate for some users.'), 403);
  assert.equal(status('Sign in to confirm you’re not a bot. Use --cookies'), 502);
  assert.equal(status('This video is unavailable'), 404);
  assert.equal(status('Private video. Sign in if you have been granted access'), 404);
  assert.doesNotMatch(explain('ERROR: [youtube] x: HTTP Error 429', 'captions').message, /음원|소리/);
  assert.doesNotMatch(explain('ERROR: x', 'captions').message, /음원|소리/);
  assert.equal(explain('ERROR: [youtube] x: Requested format is not available.').message.includes('볼 수 없는'), false);
});

test('요청 제한은 IPv4 주소, IPv6 앞 64비트 단위로 센다', () => {
  assert.equal(clientKey('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(clientKey('2001:db8:1:2:aaaa::1'), clientKey('2001:db8:1:2:bbbb:1:2:3'));
  assert.notEqual(clientKey('2001:db8:1:2::1'), clientKey('2001:db8:1:3::1'));
});

test('중단하면 손자 프로세스까지 끝내고 중단 이유를 돌려준다', async () => {
  const folder = await mkdtemp(path.join(import.meta.dirname, '..', '.cache', 'kill-'));
  const pidFile = path.join(folder, 'pid');
  const script =
    'const c=require("child_process").spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"inherit"});' +
    'require("fs").writeFileSync(process.argv[1],String(c.pid));setInterval(()=>{},1000)';
  const controller = new AbortController();
  const done = runProcess(process.execPath, ['-e', script, pidFile], folder, controller.signal);
  let pid = 0;
  while (!pid) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    pid = Number(await readFile(pidFile, 'utf8').catch(() => '0'));
  }
  controller.abort(new Error('취소'));
  await assert.rejects(done, /취소/);
  // Linux에서는 끝난 손자 프로세스가 목록에서 지워지기까지 잠깐 걸린다.
  const alive = () => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  const deadline = Date.now() + 5000;
  while (alive() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(alive(), false);
  await rm(folder, { recursive: true });
});
