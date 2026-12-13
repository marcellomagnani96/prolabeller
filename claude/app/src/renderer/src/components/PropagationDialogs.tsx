import { useEffect, useRef, useState } from "react";
import type { Tag } from "../../../shared/types";
import { progressLabel } from "../propagation";
import { Icon } from "../theme/Icon";

/** Focus the dialog once when it opens (not on every render), and keep it there when the backdrop is clicked. */
function useDialogFocus() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const onBackdropMouseDown = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      e.preventDefault();
      ref.current?.focus();
    }
  };
  return { ref, onBackdropMouseDown };
}

/** Enter confirms only on a first press and only when focus is not on a button (a button gets its own click). */
function isConfirmKey(e: React.KeyboardEvent): boolean {
  return e.key === "Enter" && !e.repeat && !(e.target as HTMLElement).closest("button");
}

export function StructuresDialog({ title, subtitle, tags, ticked, onConfirm, onCancel }: {
  title: string; subtitle: string; tags: Tag[]; ticked?: string[]; onConfirm: (tags: string[]) => void; onCancel: () => void;
}) {
  const [on, setOn] = useState(() => new Set(ticked ?? tags.map((t) => t.name)));
  const toggle = (name: string) => setOn((s) => {
    const n = new Set(s);
    if (n.has(name)) n.delete(name);
    else n.add(name);
    return n;
  });
  const go = () => on.size > 0 && onConfirm(tags.map((t) => t.name).filter((n) => on.has(n)));
  const { ref, onBackdropMouseDown } = useDialogFocus();
  return (
    <div className="modal-backdrop" onMouseDown={onBackdropMouseDown} onKeyDown={(e) => {
      if (isConfirmKey(e)) go();
      if (e.key === "Escape") onCancel();
      e.stopPropagation();
    }}>
      <div className="modal small" tabIndex={-1} ref={ref}>
        <h2>{title}</h2>
        <p className="hint">{subtitle}</p>
        {tags.map((t) => (
          <label key={t.name} className="check">
            <input type="checkbox" checked={on.has(t.name)} onChange={() => toggle(t.name)} />
            <span className="swatch" style={{ background: t.color }} /> {t.name}
          </label>
        ))}
        <div className="modal-buttons">
          <button onClick={onCancel}><Icon name="cancel" /> Cancel <kbd>Esc</kbd></button>
          <button className="primary" disabled={on.size === 0} onClick={go}><Icon name="prop-forward" /> Propagate <kbd>Enter</kbd></button>
        </div>
      </div>
    </div>
  );
}

export function ProgressDialog({ done, total, onCancel }: { done: number; total: number; onCancel: () => void }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  const { ref, onBackdropMouseDown } = useDialogFocus();
  return (
    <div className="modal-backdrop" onMouseDown={onBackdropMouseDown} onKeyDown={(e) => (e.key === "Escape" && onCancel(), e.stopPropagation())}>
      <div className="modal small" tabIndex={-1} ref={ref}>
        <h2>Propagating…</h2>
        <p className="hint">{progressLabel(done, total)}</p>
        <div className="progress"><i style={{ width: `${pct}%` }} /></div>
        <p className="hint">If you cancel, every frame stays as it was.</p>
        <div className="modal-buttons">
          <button onClick={onCancel}><Icon name="cancel" /> Cancel <kbd>Esc</kbd></button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, text, confirm, cancel, danger, onConfirm, onCancel, onEscape = onCancel }: {
  title: string; text: string; confirm: string; cancel: string; danger?: boolean; onConfirm: () => void; onCancel: () => void;
  onEscape?: () => void; // when Escape must not be the cancel button (default: it is)
}) {
  const { ref, onBackdropMouseDown } = useDialogFocus();
  return (
    <div className="modal-backdrop" onMouseDown={onBackdropMouseDown} onKeyDown={(e) => {
      if (isConfirmKey(e)) onConfirm();
      if (e.key === "Escape") onEscape();
      e.stopPropagation();
    }}>
      <div className="modal small" tabIndex={-1} ref={ref}>
        <h2>{title}</h2>
        <p className="hint" style={{ whiteSpace: "pre-wrap" }}>{text}</p>
        <div className="modal-buttons">
          <button onClick={onCancel}><Icon name="cancel" /> {cancel}</button>
          <button className={danger ? "bad" : "primary"} onClick={onConfirm}><Icon name={danger ? "warning" : "ok"} /> {confirm}</button>
        </div>
      </div>
    </div>
  );
}
