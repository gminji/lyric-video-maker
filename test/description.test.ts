import assert from 'node:assert/strict';
import { test } from 'node:test';
import { descriptionLyrics } from '../src/lib/description.ts';

const verse = ['창밖에 비가 내리면', '너를 떠올리곤 해', '젖은 골목을 걷다가', '문득 멈춰 서 있어'];
const chorus = ['돌아가는 길은 멀고', '불빛은 하나둘 꺼져', '그래도 나는 걸을게', '네가 있는 쪽으로', '조금 늦더라도 걸을게', '네가 있는 쪽으로', '비가 그치면 닿을까'];
const song = [...verse, '', ...chorus].join('\n');
const links = '멜론 : https://example.com/a\n지니 : https://example.com/b';
const credits = '작사 : 아무개\n작곡 : 아무개\n편곡 : 홍길동';

test("'가사' 제목 아래의 글을 링크가 나오기 전까지 가져온다", () => {
  for (const heading of ['가사:', '[가사]', '■ 가사', 'Lyrics', '(Lyrics):', '가사 / Lyrics', '🎵 Lyrics 🎵', '歌詞', '【歌詞】']) {
    const text = ['아무개 - 빗길', '새 싱글이 나왔습니다.', '', heading, '', verse.join('\n'), '', '아무개 Official', links].join('\n');
    assert.equal(descriptionLyrics(text), verse.join('\n'), heading);
  }
});

test('제목이 없어도 짧은 줄이 길게 이어지면 가사로 본다', () => {
  assert.equal(descriptionLyrics([song, '', '', '아무개 정규 1집 [빗길]', '', '', links, '', credits].join('\n')), song);
  assert.equal(descriptionLyrics(['아무개 - 빗길', '', credits, '', song, '', '#아무개 #빗길'].join('\n')), song);
});

test('원문 뒤에 번역이 이어지면 원문만 가져온다', () => {
  const english = Array.from({ length: 12 }, (_, index) => 'and I keep walking down the road ' + index).join('\n');
  assert.equal(descriptionLyrics([song, '--', english].join('\n')), song);
  assert.equal(descriptionLyrics(['[English]', english, '', '[가사]', song].join('\n')), song);
  assert.equal(descriptionLyrics(['[English]', english].join('\n')), null);
});

test('가사 안의 쌍점, 빈 줄, 구간 표시에서 끊지 않는다', () => {
  assert.equal(descriptionLyrics(song.replaceAll('\n\n', '\n\n\n')), song);
  const end = '\n\n' + credits + '\n' + links;
  // 줄 전체가 구간 이름이거나 부르는 사람이면 빠지고, 나머지는 그대로 남는다.
  for (const part of ['Verse 1:', 'Chorus:', '[Verse 1]:', '[Pre-Chorus]', '【サビ】', '〈후렴〉', '2절', '[민지]']) {
    assert.equal(descriptionLyrics(['가사', part, ...verse, '', part, ...chorus].join('\n') + end), [...verse, '', ...chorus].join('\n'), part);
  }
  for (const line of [
    '* 후렴 첫 줄', '※ 다시 한번', '(Follow me, follow me)', '(Listen to my heart)', '(Blinking lights)', '민수:', '그가 말했지:',
    '남: 어디로 갈까\n여: 바다로 가자', '남: 어디로\n여: 바다로\n남: 언제쯤\n여: 지금 바로', 'Words fly by the window', '노래를 불러줘 - 오늘 밤',
    '12:45 막차를 타고', '#1 in my heart', '사랑해 사랑해 사랑해', 'Hallelujah\nHallelujah',
  ]) {
    const text = [...verse, line, ...chorus, '', line].join('\n');
    assert.equal(descriptionLyrics('가사\n' + text + end), text, line);
  }
  for (const line of ['24 시간 너만 생각해', '7 days a week I wait', '♥ 사랑해', '그때 네가 말했지: 걱정 마', '아주 긴 랩을 '.repeat(8).trim()]) {
    const text = [...verse, line, ...chorus, '', ...verse].join('\n');
    assert.equal(descriptionLyrics(text + end), text, line);
  }
});

test('구분선 뒤에 이어지는 연은 붙이고, 인사말은 붙이지 않는다', () => {
  for (const line of ['---', '~~~', 'ーーーー', 'ㅡㅡㅡ', '―――', '▬▬▬▬', '═══', '～～～', '--- ☆ ---', '* * *']) {
    assert.equal(descriptionLyrics(['가사', ...verse, line, ...chorus, line, '영상이 좋았다면', '댓글을 남겨 주세요', '다음에 또 만나요'].join('\n')), song, line);
    assert.equal(descriptionLyrics([song, line, '들어 주신 여러분', '고맙습니다'].join('\n')), song, line);
  }
});

test('영상 제목이나 소개글보다 진짜 가사를 고른다', () => {
  const talk = ['요즘 자주 듣는 노래예요', '퇴근길에 들으면 좋아요', '처음 들은 날이 생각나요', '가을에 잘 어울려요', '여러분은 어떠세요'];
  assert.equal(descriptionLyrics(['아무개 - 빗길 [가사]', ...talk, '', links, '', song].join('\n')), song);
  assert.equal(descriptionLyrics([...talk, ...talk, '---', ...song.split('\n'), '', ...verse, '', ...chorus].join('\n')), [song, song].join('\n\n'));
});

test('가사 제목과 번역·발음 제목을 구별한다', () => {
  for (const heading of ['노랫말', '가사 전문', '<가사>', '가사입니다', 'Lyrics (한글)', 'Lyrics Below', 'Letra', 'Korean Lyrics:', '가사 ⬇️', '❤️ Lyrics ❤️', '가사전문', '노래가사', '日本語歌詞']) {
    assert.equal(descriptionLyrics(['새 노래를 올립니다', heading, ...verse].join('\n')), verse.join('\n'), heading);
  }
  const other = ['밖에 비가 오면 네 생각이 난다', '젖은 길을 걷는다', '문득 멈춘다', '다시 걷는다', '너에게 간다'];
  for (const heading of [
    '[한국어 번역]', '한국어 해석', '가사 해석', '한글 번역', '[Korean Translation]', '日本語訳', '한글 발음', 'Pinyin', '中文翻譯', 'Eng Trans', '[English]', 'Romanized Lyrics',
  ]) assert.equal(descriptionLyrics([song, '', heading, ...other].join('\n')), song, heading);
});

test('원문, 발음, 번역을 나눠 적은 설명란에서 원문을 고른다', () => {
  const other = Array.from({ length: 11 }, (_, index) => 'changbakke biga naerimyeon ' + index).join('\n');
  for (const [reading, original, english] of [['[Romanized]', '[Hangul]', '[English]'], ['[발음]', '[한글]', '[번역]'], ['Romanization:', 'Korean:', 'English:']]) {
    assert.equal(descriptionLyrics([reading, other, '', original, song, '', english, other].join('\n')), song, original);
  }
});

test('실제 노래에 흔한 모양의 가사를 버리거나 자르지 않는다', () => {
  // 제목 없이: 같은 말이 되풀이되는 노래, 긴 랩, 한 낱말로 끝나는 노래, 나눠 부르는 노래
  const every = ['every step you take', 'every move you make', 'I will be watching you', '', 'every night you stay', 'every game you play', 'I will be watching you'];
  const chant = [...every, '', ...every, '', 'oh can you see', 'you belong to me', 'I will be watching you'].join('\n');
  assert.equal(descriptionLyrics(chant), chant);
  const rap = Array.from({ length: 14 }, (_, index) => (index % 3 ? 'his palms are cold and the room is getting smaller ' : 'he opens his mouth but the words will not come out while everybody is looking at him ') + index).join('\n');
  assert.equal(descriptionLyrics(rap), rap);
  const praise = song.replace('비가 그치면 닿을까', 'we sing Hallelujah') + '\n\nHallelujah\nHallelujah';
  assert.equal(descriptionLyrics(praise), praise);
  const duet = song.split('\n').filter(Boolean).map((row, index) => (index % 2 ? '여: ' : '남: ') + row).join('\n');
  assert.equal(descriptionLyrics(duet), duet);
  const trio = [...verse, '민지: 어디로', '하니: 바다로', '해린: 지금', ...chorus].join('\n');
  assert.equal(descriptionLyrics('가사\n' + trio), trio);
});

test('홀로 적힌 Lyrics나 태그를 가사 제목으로 여기지 않는다', () => {
  const roles = ['Lyrics', '홍길동', 'Music', '김철수', 'Arrangement', '이영희', 'Mix', '박민수'].join('\n');
  const long = [song, '', song].join('\n');
  assert.equal(descriptionLyrics([roles, '', links, '', long].join('\n')), long);
  assert.equal(descriptionLyrics(['Tags:', 'lyrics', 'rain road', 'rain road song', 'rain road video', 'rain road sing'].join('\n')), null);
});

test('시간을 함께 적은 가사는 시간을 떼고 가져온다', () => {
  assert.equal(descriptionLyrics('가사\n' + verse.map((row, index) => '0:1' + index + ' ' + row).join('\n')), verse.join('\n'));
  assert.equal(descriptionLyrics('가사\n' + verse.map((row, index) => '[00:1' + index + '.50]' + row).join('\n')), verse.join('\n'));
});

test('눈에 보이지 않는 글자를 지운다', () => {
  assert.equal(descriptionLyrics('가사\n' + verse.join('\n\u{200b}\n')), verse.join('\n\n'));
});

test('소개글, 크레딧, 수록곡, 일정은 가사로 보지 않는다', () => {
  const people = ['도움을 주신 분들', '김가나 이다라 박마바 최사아', '정자차 강카타 조파하', '윤가다 장나라 임다마'].join('\n');
  const staff = ['Starring', ...Array.from({ length: 12 }, (_, index) => ['Anna Smith', 'Kevin Brown', 'Pyote'][index % 3])].join('\n');
  const tracks = ['＜収録内容＞', ...Array.from({ length: 14 }, (_, index) => '夜のうた' + index)].join('\n');
  const numbered = Array.from({ length: 14 }, (_, index) => index + 1 + '. 골목의 노래').join('\n');
  const tour = Array.from({ length: 14 }, (_, index) => '2024.03.' + (index + 10) + '(토) 서울 공연장').join('\n');
  const intro = Array.from({ length: 12 }, () => '이 노래는 비가 오는 날 골목을 걷다가 떠오른 생각을 그대로 옮겨 적으면서 만들게 된 노래입니다.').join('\n');
  const review = ['살다 보면 문득', '그런 생각이 듭니다.', '', '손에 쥐어진 것은 없고', '어깨는 무거웠고,', '어느새 나이를 먹습니다', '', '이 노래는 그런 이야기', '거창한 것이 아닙니다', '한마디면 된다는 이야기', '', '피아노로 시작해', '목소리가 흘러가다가', '조금씩 커지는 구성입니다'].join('\n');
  const tags = ['rebels topic', 'rebels lyrics', 'rebels easy lyrics', 'rebels showcase', 'rebels live', 'rebels audio', 'rebels 가사'].join('\n');
  const crew = ['Storyboard：', '李一二', '梁三四', 'Designer：', '陳五六', '蕭七八', '梁三四', 'Editor：', '林九十', '陳五六', '李一二', 'FX：', '黃千百', '蕭七八'].join('\n');
  const band = ['CREDIT', 'Piano 이가나', 'Guitars 임다라', 'Drum 박마바', 'Bass Guitar 민사아', 'Keyboard 이가나', 'Chorus 김자차', 'Song 남궁카', 'Recorded 강타파', '강타파 at 하늘 Studio', 'Mixing 강타파 at 하늘 Studio', 'Mastering 최하나'].join('\n');
  const manyTags = ['rebels', 'lyritix', 'idol'].flatMap((name) => ['topic', 'lyrics', 'showcase', 'live', 'cover', 'karaoke', '1 hour', 'distribution'].map((word) => name + ' ' + word)).join('\n');
  for (const text of ['', links, review, tags, manyTags, crew, band, credits, people, staff, tracks, numbered, tour, intro, '아무개 - 빗길 [가사/Lyrics]\n\n' + credits + '\n\n오류 제보는 댓글로 부탁드립니다']) {
    assert.equal(descriptionLyrics(text), null, text.slice(0, 30));
  }
});

test('일부러 길게 만든 설명란도 바로 끝난다', () => {
  const pieces = ['music,a', 'a:', 'verse ', 'a ', '1:', '[', '- ', 'ー ', '가사 ', '@', 'music & a', ' and a', '남: ', '2024.', '(', '\\n', '.com'];
  for (const piece of pieces) {
    for (const text of ['가사\n' + (piece + 'b\n').repeat(5000 / piece.length), piece.repeat(5000 / piece.length), (piece + '\n').repeat(5000 / piece.length), 'music' + piece.repeat(5000 / piece.length) + '!']) {
      const start = performance.now();
      descriptionLyrics(text);
      assert.ok(performance.now() - start < 300, piece);
    }
  }
});
