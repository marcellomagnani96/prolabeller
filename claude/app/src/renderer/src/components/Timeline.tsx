import { useRef } from "react";

interface Props {
  total: number;
  index: number;
  tagged: number[];
  range?: [number, number] | null;
  onSeek: (index: number) => void;
}

/** Whole-video strip: a tick for every labelled frame, a cursor for the current one. */
export function Timeline({ total, index, tagged, range, onSeek }: Props) {
  const bar = useRef<HTMLDivElement>(null);
  const pct = (i: number) => (total > 1 ? (i / (total - 1)) * 100 : 0);

  function seekFrom(clientX: number) {
    const rect = bar.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onSeek(Math.round(x * (total - 1)));
  }

  return (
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
  );
}
