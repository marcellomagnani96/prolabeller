import type { Interval } from "../propagation";
import { Icon } from "../theme/Icon";

interface Props {
  nText: string; // what is typed in the N field (it may be empty or out of range until the field loses focus)
  onNText: (text: string) => void;
  onNCommit: () => void; // blur: clamp and remember
  fromReason: string | null; // why "from this frame" is disabled; null = enabled
  onForward: () => void;
  onBack: () => void;
  interval: Interval;
  onStart: () => void;
  onEnd: () => void;
  onRange: () => void;
  busy: boolean;
  samReason: string | null; // SAM missing or broken: propagation is off
}

/** One row: propagate from this frame (P / Shift+P) or over an interval ([ ] then the button). Keys are in the tooltips. */
export function PropagationBar({ nText, onNText, onNCommit, fromReason, onForward, onBack, interval, onStart, onEnd, onRange, busy, samReason }: Props) {
  const off = busy || fromReason !== null;
  const ready = interval.start !== null && interval.end !== null;
  return (
    <div className="prop-bar">
      <span className="prop-label">Propagate</span>
      <button disabled={off} onClick={onBack} title={fromReason ?? "Propagate back from this frame (⇧P)"}>
        <Icon name="prop-back" /> Back
      </button>
      <button disabled={off} onClick={onForward} title={fromReason ?? "Propagate forward from this frame (P)"}>
        <Icon name="prop-forward" /> Forward
      </button>
      <label className="prop-n" title="How many frames Back/Forward propagate">
        N <input type="number" min={1} max={100} value={nText} onChange={(e) => onNText(e.target.value)} onBlur={onNCommit} />
      </label>
      <span className="divider" />
      <span className="prop-label">Interval</span>
      <button disabled={busy} onClick={onStart} className={interval.start !== null ? "selected" : ""} title="Mark this frame as the interval start ([)">
        <Icon name="range-start" /> Start
      </button>
      <button disabled={busy} onClick={onEnd} className={interval.end !== null ? "selected" : ""} title="Mark this frame as the interval end (])">
        <Icon name="range-end" /> End
      </button>
      <button className="primary" disabled={busy || !ready || samReason !== null} onClick={onRange} title={samReason ?? "Fill every frame between Start and End"}>
        <Icon name="prop-range" /> Propagate
      </button>
    </div>
  );
}
