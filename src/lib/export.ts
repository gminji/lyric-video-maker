import {
  AudioBufferSource,
  BufferTarget,
  canEncodeAudio,
  canEncodeVideo,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
} from 'mediabunny';
import { drawScene, type Scene } from './render.ts';

const FPS = 30;

export type ExportProgress = { ratio: number; secondsLeft: number | null };

export async function exportVideo(
  scene: Scene,
  audio: AudioBuffer,
  offset: number,
  onProgress: (progress: ExportProgress) => void,
  signal: AbortSignal,
): Promise<Blob> {
  const { width, height } = scene;
  const videoQuality = new Quality({ bitrate: height >= 1080 ? 6_000_000 : 3_500_000 });
  const audioQuality = new Quality({ bitrate: 192_000 });
  if (!isSecureContext) throw new Error('영상 만들기는 https 주소나 이 PC의 localhost 주소에서만 됩니다.');
  if (!('VideoEncoder' in globalThis) || !(await canEncodeVideo('avc', { width, height, quality: videoQuality }))) {
    throw new Error('이 브라우저는 MP4 영상 만들기를 지원하지 않습니다. PC의 최신 Chrome이나 Edge에서 열어 주세요.');
  }
  // 리눅스 등 AAC 인코더가 없는 브라우저에서는 내장 인코더를 쓴다.
  if (!(await canEncodeAudio('aac', { numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate, quality: audioQuality }))) {
    const { registerAacEncoder } = await import('@mediabunny/aac-encoder');
    registerAacEncoder();
  }

  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { alpha: false })!;
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: 'avc', quality: videoQuality });
  const sound = new AudioBufferSource({ codec: 'aac', quality: audioQuality });
  output.addVideoTrack(video, { frameRate: FPS });
  output.addAudioTrack(sound);
  output.setMetadataTags({ title: scene.title, artist: scene.artist });

  try {
    await output.start();
    let soundError: unknown = null;
    const soundDone = sound.add(audio).then(
      () => sound.close(),
      (error) => void (soundError = error),
    );
    const frames = Math.ceil(audio.duration * FPS);
    const startedAt = performance.now();
    for (let frame = 0; frame < frames; frame++) {
      signal.throwIfAborted();
      if (soundError) throw soundError;
      drawScene(context, scene, frame / FPS, offset);
      await video.add(frame / FPS, 1 / FPS);
      if (frame % 15 === 0) {
        const ratio = frame / frames;
        const elapsed = (performance.now() - startedAt) / 1000;
        onProgress({ ratio, secondsLeft: elapsed > 2 ? (elapsed / ratio) * (1 - ratio) : null });
      }
    }
    video.close();
    await soundDone;
    if (soundError) throw soundError;
    await output.finalize();
  } catch (error) {
    await output.cancel();
    throw error;
  }
  return new Blob([output.target.buffer!], { type: 'video/mp4' });
}
