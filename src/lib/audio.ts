import { ALL_FORMATS, BlobSource, Input } from 'mediabunny';
import type { SourceMeta } from './title.ts';

export const MAX_AUDIO_SECONDS = 15 * 60;

export type LoadedAudio = {
  url: string;
  buffer: AudioBuffer;
  duration: number;
  /** 0~1로 정규화한 파형. 시간 막대에 쓴다. */
  peaks: number[];
};

const tooLong = () => new Error('15분이 넘는 음원은 지원하지 않습니다.');

function computePeaks(buffer: AudioBuffer, count: number): number[] {
  const samples = buffer.getChannelData(0);
  const size = Math.floor(samples.length / count);
  const peaks = Array.from({ length: count }, (_, index) => {
    let sum = 0;
    const start = index * size;
    for (let i = start; i < start + size; i += 8) sum += samples[i] * samples[i];
    return Math.sqrt(sum / Math.max(1, size / 8));
  });
  const top = Math.max(...peaks) || 1;
  return peaks.map((peak) => peak / top);
}

/** 5.1채널 등은 영상에 담을 때 문제가 될 수 있어 스테레오로 섞는다. */
async function toStereo(buffer: AudioBuffer): Promise<AudioBuffer> {
  if (buffer.numberOfChannels <= 2) return buffer;
  const context = new OfflineAudioContext(2, buffer.length, buffer.sampleRate);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  return context.startRendering();
}

export async function loadAudio(blob: Blob): Promise<LoadedAudio> {
  // 긴 파일을 통째로 풀면 메모리가 모자라므로, 풀기 전에 길이부터 본다.
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  if ((await input.canRead()) && (await input.computeDuration()) > MAX_AUDIO_SECONDS) throw tooLong();
  const bytes = await blob.arrayBuffer();
  const decoded = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes).catch((cause) => {
    throw new Error('재생할 수 없는 파일입니다. mp3, m4a, wav, flac, ogg 파일을 올려 주세요.', { cause });
  });
  if (decoded.duration > MAX_AUDIO_SECONDS) throw tooLong();
  const buffer = await toStereo(decoded);
  return { url: URL.createObjectURL(blob), buffer, duration: buffer.duration, peaks: computePeaks(buffer, 320) };
}

/** 파일 안의 곡 정보 태그를 읽는다. 태그가 없으면 파일 이름만 쓴다. */
export async function readFileMeta(file: File): Promise<SourceMeta> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  if (!(await input.canRead())) return { title: file.name };
  const tags = await input.getMetadataTags();
  return { title: file.name, track: tags.title || undefined, artist: tags.artist || undefined };
}
