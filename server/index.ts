import { createServer } from 'node:http';
import path from 'node:path';
import sirv from 'sirv';
import { createApi } from './api.ts';
import { clearWorkDir } from './youtube.ts';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 4173);
const trustProxy = process.env.TRUST_PROXY === '1';
const isLocal = ['127.0.0.1', 'localhost', '::1'].includes(HOST) && !trustProxy;
// 내 PC에서만 열 때는 켜고, 외부에 공개할 때는 YOUTUBE_ENABLED=1로 직접 켜야 한다.
const youtube = process.env.YOUTUBE_ENABLED ? process.env.YOUTUBE_ENABLED === '1' : isLocal;

await clearWorkDir();
const api = createApi({ youtube, trustProxy });
const files = sirv(path.resolve(import.meta.dirname, '..', 'dist'), { etag: true });

createServer((request, response) => {
  // 화면 파일은 모두 작아 나눠 받을 일이 없고, 잘못된 범위 요청은 sirv에서 예외를 일으킨다.
  delete request.headers.range;
  void api(request, response, () =>
    files(request, response, () => {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('없는 페이지입니다.');
    }),
  );
}).listen(PORT, HOST, () => {
  console.log('가사지가 열렸습니다: http://localhost:' + PORT);
  console.log('끄려면 이 창에서 Ctrl+C를 누르세요.');
});
