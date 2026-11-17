import { useEffect, useRef, useState } from "react";
import { useCommandKeys, withKey } from "../prefs";
import { counts, matches, type Cell, type Filter } from "../propagation";
import { Icon, type IconName } from "../theme/Icon";

interface Props {
  defaultOpen: boolean;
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

const FILTERS: [Filter, string, IconName][] = [["all", "All", "video"], ["todo", "To review", "show"], ["sus", "Suspicious", "warning"]];

/** Layout version 1: one square per propagated frame, under the timeline. Click or drag to move. */
export function ReviewStrip(p: Props) {
  const strip = useRef<HTMLDivElement>(null);
  const { keyOf } = useCommandKeys();
  const c = counts(p.cells);
  useEffect(() => {
    strip.current?.querySelector(".cell.cur")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [p.current]);
  const [open, setOpen] = useState(p.defaultOpen);
  // Only clips with at least one propagated frame have something to review.
  if (!p.cells.some((cell) => cell.kind !== "key")) return null;

  const chips = (
    <span className="chips">
      {([["todo", c.todo, "to review"], ["sus", c.sus, "suspicious"], ["acc", c.acc, "accepted"], ["cor", c.cor, "corrected"], ["rej", c.rej, "rejected"]] as const).map(
        ([k, n, label]) => (
          <span key={k} className={`chip-count ${n ? "" : "zero"}`} title={`${n} ${label}`}>
            <i className={k} /> <span className="num">{n}</span>
          </span>
        ),
      )}
      <span className="chip-count" title="Key frame: labelled by you, or accepted/corrected"><i className="key" /> key frame</span>
    </span>
  );
  if (!open)
    return (
      <div className="review closed">
        <button className="ghost" onClick={() => setOpen(true)} title="Show the review strip">
          <Icon name="expand" /> Review
        </button>
        {chips}
      </div>
    );

  const seekAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-index]");
    if (el) p.onSeek(Number(el.dataset.index));
  };

  return (
    <div className="review">
      <div className="review-head">
        <button className="ghost" onClick={() => setOpen(false)} title="Hide the review strip">
          <Icon name="collapse" /> Review
        </button>
        {chips}
        <div className="filters">
          {FILTERS.map(([k, label, icon]) => (
            <button key={k} className={p.filter === k ? "selected" : ""} onClick={() => p.onFilter(k)}>
              <Icon name={icon} /> {label}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <button className="ok" disabled={!p.canAccept} onClick={p.onAccept} title={withKey("Accept this frame", keyOf("accept"))}><Icon name="accept" /> Accept</button>
        <button className="bad" disabled={!p.canReject} onClick={p.onReject} title={withKey("Reject this frame", keyOf("reject"))}><Icon name="reject" /> Reject</button>
        <button disabled={!p.canPromote} onClick={p.onPromote} title="Make this frame a key frame and re-propagate the unreviewed frames around it"><Icon name="promote" /> Promote</button>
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
    </div>
  );
}
