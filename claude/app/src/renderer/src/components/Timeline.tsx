import { useRef } from "react";
import { useCommandKeys, withKey } from "../prefs";
import { Icon } from "../theme/Icon";

interface Props {
  total: number;
  index: number;
  fps: number;
  tagged: number[];
  range?: [number, number] | null;
  onSeek: (index: number) => void;
  playing: boolean;
  onPlay: () => void; // toggles play/pause (Space)
  speed: number;
  onSpeed: (speed: number) => void;
}

export const SPEEDS = [0.5, 1, 2];

/** m:ss, or m:ss.cc with `cents`. */
export function clock(seconds: number, cents = false): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${(cents ? s.toFixed(2) : String(Math.floor(s))).padStart(cents ? 5 : 2, "0")}`;
}

/** A step in seconds that gives at most ~12 labels along the bar. */
export function secondStep(duration: number): number {
  return [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => duration / s <= 12) ?? 1200;
}

/** Video bar: play/pause, speed, time, and the whole-video strip with labelled frames and seconds. */
export function Timeline({ total, index, fps, tagged, range, onSeek, playing, onPlay, speed, onSpeed }: Props) {
  const bar = useRef<HTMLDivElement>(null);
  const { keyOf } = useCommandKeys();
  const pct = (i: number) => (total > 1 ? (i / (total - 1)) * 100 : 0);
  const duration = total > 1 ? (total - 1) / fps : 0;
  const step = secondStep(duration);
  const marks: number[] = [];
  for (let s = 0; s <= duration; s += step) marks.push(s);

  function seekFrom(clientX: number) {
    const rect = bar.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onSeek(Math.round(x * (total - 1)));
  }

  return (
    <div className="videobar">
      <button className="play" onClick={onPlay} disabled={total < 2} title={withKey(playing ? "Pause" : "Play", keyOf("play"))}>
        <Icon name={playing ? "pause" : "play"} /> {playing ? "Pause" : "Play"}
      </button>
      <select className="speed" value={speed} onChange={(e) => (onSpeed(Number(e.target.value)), e.currentTarget.blur())} title="Playback speed">
        {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
      </select>
      <span className="clock num">{clock(index / fps, true)} / {clock(duration)}</span>
      <div className="timeline-wrap">
        <div
          className="timeline"
          ref={bar}
          onMouseDown={(e) => {
            seekFrom(e.clientX);
            const move = (ev: MouseEvent) => seekFrom(ev.clientX);
            const up = () => {
              window.removeEventListener("mousemove", move);
              window.removeEventListener("mouseup", up);
            };
            window.addEventListener("mousemove", move);
            window.addEventListener("mouseup", up);
          }}
        >
          {range && (
            <div className="range" style={{ left: `${pct(range[0])}%`, width: `${pct(range[1]) - pct(range[0])}%` }} />
          )}
          {tagged.map((i) => (
            <div key={i} className="tick" style={{ left: `${pct(i)}%` }} />
          ))}
          <div className="cursor" style={{ left: `${pct(index)}%` }} />
        </div>
        <div className="seconds">
          {marks.map((s) => (
            <span key={s} className="num" style={{ left: `${duration ? (s / duration) * 100 : 0}%` }}>{clock(s)}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
