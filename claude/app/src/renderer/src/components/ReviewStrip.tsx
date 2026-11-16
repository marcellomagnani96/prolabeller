import { useEffect, useRef } from "react";
import { counts, matches, type Cell, type Filter } from "../propagation";
import { Icon, type IconName } from "../theme/Icon";

interface Props {
  cells: Cell[];
  current: number;
  filter: Filter;
  onFilter: (f: Filter) => void;
  onSeek: (index: number) => void;
  onAccept: () => void;
  onReject: () => void;
  onPromote: () => void;
  canAccept: boolean;
  canReject: boolean;
  canPromote: boolean;
}

const FILTERS: [Filter, string, IconName][] = [["all", "All", "video"], ["todo", "To review", "show"], ["sus", "Suspicious only", "warning"]];

/** Layout version 1: one square per propagated frame, under the timeline. Click or drag to move. */
export function ReviewStrip(p: Props) {
  const strip = useRef<HTMLDivElement>(null);
  const c = counts(p.cells);
  useEffect(() => {
    strip.current?.querySelector(".cell.cur")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [p.current]);
  if (p.cells.length === 0) return null;

  const seekAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-index]");
    if (el) p.onSeek(Number(el.dataset.index));
  };

  return (
    <div className="review">
      <div className="review-head">
        <b>Review</b>
        <span className="muted">
          <span className="num">{c.todo + c.sus}</span> to review · <span className="num">{c.sus}</span> suspicious · <span className="num">{c.acc}</span> accepted · <span className="num">{c.cor}</span> corrected · <span className="num">{c.rej}</span> rejected
        </span>
        <span className="spacer" />
        <div className="filters">
          {FILTERS.map(([k, label, icon]) => (
            <button key={k} className={p.filter === k ? "selected" : ""} onClick={() => p.onFilter(k)}>
              <Icon name={icon} /> {label}
            </button>
          ))}
        </div>
      </div>
      <div
        className="strip"
        ref={strip}
        onMouseDown={(e) => {
          seekAt(e.clientX, e.clientY);
          const move = (ev: MouseEvent) => seekAt(ev.clientX, ev.clientY);
          const up = () => {
            window.removeEventListener("mousemove", move);
            window.removeEventListener("mouseup", up);
          };
          window.addEventListener("mousemove", move);
          window.addEventListener("mouseup", up);
        }}
      >
        {p.cells.map((cell) => (
          <div
            key={cell.index}
            data-index={cell.index}
            className={`cell ${cell.kind} ${cell.index === p.current ? "cur" : ""} ${matches(cell.kind, p.filter) || cell.kind === "key" ? "" : "dim"}`}
            title={`frame ${cell.index + 1}`}
          />
        ))}
      </div>
      <div className="review-head">
        <span className="legend">
          <i className="todo" /> to review <i className="sus" /> suspicious <i className="acc" /> accepted
          <i className="cor" /> corrected <i className="rej" /> rejected <i className="key" /> your frame
        </span>
        <span className="spacer" />
        <button className="ok" disabled={!p.canAccept} onClick={p.onAccept}><Icon name="accept" /> Accept <kbd>Enter</kbd></button>
        <button className="bad" disabled={!p.canReject} onClick={p.onReject}><Icon name="reject" /> Reject <kbd>Del</kbd></button>
        <button disabled={!p.canPromote} onClick={p.onPromote}><Icon name="promote" /> Promote &amp; re-propagate</button>
      </div>
    </div>
  );
}
