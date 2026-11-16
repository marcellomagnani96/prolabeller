import type { Interval } from "../propagation";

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
}

/** Above the video: propagate from this frame (P / Shift+P) or over an interval ([ ] then the button). */
export function PropagationBar({ nText, onNText, onNCommit, fromReason, onForward, onBack, interval, onStart, onEnd, onRange, busy }: Props) {
  const off = busy || fromReason !== null;
  const ready = interval.start !== null && interval.end !== null;
  return (
    <div className="prop-bar">
      <span className="prop-label">From this frame</span>
      <button disabled={off} onClick={onBack} title={fromReason ?? "Propagate back (⇧P)"}>
        ◀ Propagate back <kbd>⇧P</kbd>
      </button>
      <button disabled={off} onClick={onForward} title={fromReason ?? "Propagate forward (P)"}>
        Propagate forward ▶ <kbd>P</kbd>
      </button>
      <label className="muted">
        N <input type="number" min={1} max={100} value={nText} onChange={(e) => onNText(e.target.value)} onBlur={onNCommit} />
      </label>
      <span className="divider" />
      <span className="prop-label">Interval</span>
      <button disabled={busy} onClick={onStart} className={interval.start !== null ? "selected" : ""}>
        Start <kbd>[</kbd>
      </button>
      <button disabled={busy} onClick={onEnd} className={interval.end !== null ? "selected" : ""}>
        End <kbd>]</kbd>
      </button>
      <button className="primary" disabled={busy || !ready} onClick={onRange}>
        Propagate interval
      </button>
    </div>
  );
}
