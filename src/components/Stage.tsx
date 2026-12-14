import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { LoadedAudio } from '../lib/audio.ts';
import { activeLineIndex, formatTime } from '../lib/lrc.ts';
import { drawScene, LEAD_SECONDS, type Scene } from '../lib/render.ts';

type Props = {
  audio: LoadedAudio;
  scene: Scene | null;
  offset: number;
  player: RefObject<HTMLAudioElement | null>;
  onActive: (index: number) => void;
  onSeek: (time: number) => void;
  /** 스페이스바로 재생하고 멈출지. 시간을 맞추는 중에는 줄을 찍는 데 쓴다. */
  spaceToggles: boolean;
};

export function Stage({ audio, scene, offset, player, onActive, onSeek, spaceToggles }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!scene) return;
    const context = canvas.current!.getContext('2d', { alpha: false })!;
    let frame = 0;
    let drawnAt = -1;
    let active: number | null = null;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const time = player.current!.currentTime;
      if (time === drawnAt) return;
      drawnAt = time;
      drawScene(context, scene, time, offset);
      strip.current!.style.setProperty('--played', time / scene.duration + '');
      slider.current!.value = time + '';
      slider.current!.setAttribute('aria-valuetext', formatTime(time));
      clock.current!.textContent = formatTime(time);
      const index = activeLineIndex(scene.lines, time - offset + LEAD_SECONDS);
      if (index !== active) {
        active = index;
        onActive(index);
      }
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [scene, offset, player, onActive]);

  function toggle() {
    const element = player.current!;
    if (element.paused) void element.play();
    else element.pause();
  }

  useEffect(() => {
    if (!spaceToggles) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || (event.target as HTMLElement).closest('input:not([type=range]), textarea, select, button')) return;
      event.preventDefault();
      toggle();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const wave = useMemo(
    () => audio.peaks.map((peak, index) => 'M' + (index + 0.5) + ' ' + (20 - Math.max(0.6, peak * 18)) + 'V' + (20 + Math.max(0.6, peak * 18))).join(''),
    [audio],
  );
  const viewBox = '0 0 ' + audio.peaks.length + ' 40';

  return (
    <section className="stage" aria-label="미리보기">
      <canvas ref={canvas} width={1280} height={720} onClick={toggle} />
      <audio
        ref={player}
        src={audio.url}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      <div className="transport">
        <button type="button" className="play" onClick={toggle} aria-label={playing ? '일시정지' : '재생'}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 4.8v14.4L19.5 12z" />}
          </svg>
        </button>
        <span className="time" ref={clock}>
          0:00
        </span>
        <div className="strip" ref={strip}>
          <svg className="wave" viewBox={viewBox} preserveAspectRatio="none" aria-hidden="true">
            <path d={wave} />
          </svg>
          <svg className="wave played" viewBox={viewBox} preserveAspectRatio="none" aria-hidden="true">
            <path d={wave} />
          </svg>
          <input
            ref={slider}
            type="range"
            min={0}
            max={audio.duration}
            step={0.1}
            defaultValue={0}
            aria-label="재생 위치"
            onChange={(event) => onSeek(Number(event.target.value))}
          />
        </div>
        <span className="time">{formatTime(audio.duration)}</span>
      </div>
    </section>
  );
}
