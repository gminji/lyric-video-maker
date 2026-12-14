# 가사지

유튜브 링크나 음원 파일을 넣으면 앨범 표지와 시간이 맞는 가사를 자동으로 찾아 가사 영상(MP4)을 만드는 웹앱입니다.

**바로 써 보기: https://gminji.github.io/lyric-video-maker/** (Chrome 또는 Edge, 음원 파일 업로드만 지원)

유튜브 링크로 만들려면 아래처럼 내 PC에서 실행합니다.

## 실행

### Windows

1. 이 저장소의 **Code → Download ZIP**으로 코드를 받아 압축을 풉니다.
2. `start.bat`을 두 번 누릅니다. (Node.js 24 이상 필요)
3. 브라우저(Chrome 또는 Edge)에서 http://localhost:4173 을 엽니다.
4. 끄려면 검은 창에서 Ctrl+C를 누릅니다.

### macOS

1. [Homebrew](https://brew.sh/ko/)가 없으면 먼저 설치합니다.
2. 터미널을 열고 Node.js(24 이상)와 yt-dlp를 설치합니다.

   ```bash
   brew install node yt-dlp
   ```

3. 이 저장소의 **Code → Download ZIP**으로 코드를 받아 압축을 풉니다.
4. 터미널에서 압축을 푼 폴더로 이동해 실행합니다. 다운로드 폴더에 풀었다면 아래와 같습니다.

   ```bash
   cd ~/Downloads/lyric-video-maker-main
   npm install
   npm start
   ```

5. 브라우저(Chrome 또는 Edge)에서 http://localhost:4173 을 엽니다.
6. 끄려면 터미널에서 Control+C를 누릅니다. 다음부터는 폴더로 이동해 `npm start`만 실행합니다.

개발할 때는 `npm install` 뒤에 `npm run dev`를 씁니다.

## 유튜브 링크 사용

유튜브에서 소리를 받으려면 yt-dlp가 필요합니다. 없으면 음원 업로드만 됩니다.

- **Windows:** [yt-dlp 공식 배포 페이지](https://github.com/yt-dlp/yt-dlp/releases/latest)에서 `yt-dlp.exe`를 받아, 압축을 푼 폴더 안에 `bin` 폴더를 만들어 넣습니다.
- **macOS:** 위에서 `brew install`로 설치했다면 더 할 일이 없습니다.

맞는 가사를 찾지 못했는데 영상에 올린 사람이 직접 단 자막이 있으면 그 자막을 가사로 넣습니다. 자막은 **가사 버전**에서 언어별로 고를 수 있습니다. 유튜브가 자동으로 만든 자막은 노래에서 틀린 곳이 많아 쓰지 않습니다.

유튜브 쪽이 바뀌어 추출이 안 되면 최신 버전으로 바꿉니다. Windows는 같은 파일을 새로 받아 덮어쓰고, macOS는 `brew upgrade yt-dlp`를 실행합니다.

## 동작 방식

| 단계 | 방법 |
|---|---|
| 음원 | 업로드한 파일은 브라우저 안에서만 처리. 유튜브 링크는 서버가 yt-dlp로 소리만 받아 전달하고 바로 삭제 |
| 곡 이름 | 파일 태그, 유튜브 정보, 제목에서 추정 (`src/lib/title.ts`) |
| 가사 | [LRCLIB](https://lrclib.net)에서 음원 길이와 가장 가까운 버전 선택 (`src/lib/match.ts`). 맞는 가사가 없으면 유튜브 영상에 달린 자막 사용 (`src/lib/captions.ts`) |
| 표지 | iTunes Search API. 후보 중에서 바꾸거나 직접 올릴 수 있음 |
| 발음 | 일본어·영어·중국어·한국어 노래를 브라우저 안의 사전으로 변환. 보는 사람이 한국어면 한글, 그 외에는 로마자 (`src/lib/reading/`) |
| 번역 | [MyMemory](https://mymemory.translated.net) 무료 API로 가사 문장을 보내 번역 (`src/lib/translate.ts`) |
| 영상 | 브라우저에서 H.264 + AAC로 합성 (`src/lib/render.ts`, `src/lib/export.ts`) |

## 외국어 노래

노래 언어가 번역 언어와 다르면 원문, 발음, 번역이 함께 표시됩니다. 발음과 번역은 각각 끌 수 있고, 번역 언어는 한국어, 영어, 일본어, 중국어, 스페인어 중에서 고릅니다.

- 발음과 번역은 자동으로 만들어 틀릴 수 있습니다. 가사지 아래의 **발음 고치기**, **번역 고치기**로 바로잡습니다.
- 무료 번역은 하루 5,000자 정도까지입니다. 한 번 번역한 가사는 브라우저에 남아 다시 세지 않습니다. 한도를 다 쓰면 최신 Chrome과 Edge에서는 브라우저에 내장된 번역기를 쓸 수 있습니다.
- 프랑스어, 독일어 등 그 밖의 언어는 번역만 되고 발음은 표시하지 않습니다.

## 공개할 때

- `main` 브랜치에 push하면 GitHub Actions가 테스트와 빌드를 거쳐 GitHub Pages에 자동으로 배포합니다 (`.github/workflows/pages.yml`).
- 영상 합성이 방문자의 브라우저에서 이루어지므로 다른 정적 호스팅에도 `npm run build -- --mode pages`로 나온 `dist` 폴더만 올리면 됩니다. 이때는 파일 업로드만 지원합니다.
- 브라우저가 영상 합성을 https 주소와 localhost에서만 허용하므로, 공개 주소에는 https가 꼭 필요합니다.
- 유튜브 추출까지 공개하려면 Node.js 서버가 필요합니다. `HOST`나 `TRUST_PROXY`로 외부에 여는 서버에서는 기본으로 꺼지며, `YOUTUBE_ENABLED`로 직접 켜야 합니다. 설정을 바꾸지 않고 터널이나 프록시로 이 PC를 공개하면 유튜브 기능이 켜진 채로 열리니, 그때는 `TRUST_PROXY=1`을 함께 지정합니다.

| 환경 변수 | 뜻 | 기본값 |
|---|---|---|
| `HOST` | 접속을 받을 주소. 외부 공개는 `0.0.0.0` | `127.0.0.1` |
| `PORT` | 포트 | `4173` |
| `YOUTUBE_ENABLED` | `1`이면 켜고 `0`이면 끔 | 내 PC에서만 켜짐 |
| `TRUST_PROXY` | 프록시 뒤에서 방문자 주소를 구분하려면 `1` | 꺼짐 |
| `YTDLP_PATH` | yt-dlp 위치 | `bin` 폴더, 그다음 PATH |

유튜브는 서버용 IP를 자주 막고, 남의 노래를 추출해 주는 공개 사이트는 약관과 저작권 문제가 생길 수 있습니다. 음원, 가사, 표지에는 각각 저작권이 있으므로 권리가 있는 노래에만 사용합니다.

## 검증

```bash
npm test            # 가사 해석, 제목 분석, 매칭, API
npm run typecheck
node e2e/smoke.ts <음원 파일> http://localhost:4173 .cache/e2e/out   # 실제 Edge로 전체 흐름
node e2e/foreign.ts <20초 시험음> http://localhost:4173 .cache/e2e/out [유튜브 주소]   # 발음과 번역
```
