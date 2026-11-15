import { useState } from "react";
import type { Tag } from "../../../shared/types";

export function StructuresDialog({ title, subtitle, tags, onConfirm, onCancel }: {
  title: string; subtitle: string; tags: Tag[]; onConfirm: (tags: string[]) => void; onCancel: () => void;
}) {
  const [on, setOn] = useState(() => new Set(tags.map((t) => t.name)));
  const toggle = (name: string) => setOn((s) => {
    const n = new Set(s);
    if (n.has(name)) n.delete(name);
    else n.add(name);
    return n;
  });
  const go = () => on.size > 0 && onConfirm(tags.map((t) => t.name).filter((n) => on.has(n)));
  return (
    <div className="modal-backdrop" onKeyDown={(e) => {
      if (e.key === "Enter") go();
      if (e.key === "Escape") onCancel();
      e.stopPropagation();
    }}>
      <div className="modal small" tabIndex={-1} ref={(el) => el?.focus()}>
        <h2>{title}</h2>
        <p className="hint">{subtitle}</p>
        {tags.map((t) => (
          <label key={t.name} className="check">
            <input type="checkbox" checked={on.has(t.name)} onChange={() => toggle(t.name)} />
            <span className="swatch" style={{ background: t.color }} /> {t.name}
          </label>
        ))}
        <div className="modal-buttons">
          <button onClick={onCancel}>Cancel <kbd>Esc</kbd></button>
          <button className="primary" disabled={on.size === 0} onClick={go}>Propagate <kbd>Enter</kbd></button>
        </div>
      </div>
    </div>
  );
}

export function ProgressDialog({ done, total, onCancel }: { done: number; total: number; onCancel: () => void }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="modal-backdrop" onKeyDown={(e) => (e.key === "Escape" && onCancel(), e.stopPropagation())}>
      <div className="modal small" tabIndex={-1} ref={(el) => el?.focus()}>
        <h2>Propagating…</h2>
        <p className="hint">Frame {done} of {total}</p>
        <div className="progress"><i style={{ width: `${pct}%` }} /></div>
        <p className="hint">If you cancel, every frame stays as it was.</p>
        <div className="modal-buttons">
          <button onClick={onCancel}>Cancel <kbd>Esc</kbd></button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, text, confirm, cancel, danger, onConfirm, onCancel }: {
  title: string; text: string; confirm: string; cancel: string; danger?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <div className="modal-backdrop" onKeyDown={(e) => {
      if (e.key === "Enter") onConfirm();
      if (e.key === "Escape") onCancel();
      e.stopPropagation();
    }}>
      <div className="modal small" tabIndex={-1} ref={(el) => el?.focus()}>
        <h2>{title}</h2>
        <p className="hint" style={{ whiteSpace: "pre-wrap" }}>{text}</p>
        <div className="modal-buttons">
          <button onClick={onCancel}>{cancel}</button>
          <button className={danger ? "bad" : "primary"} onClick={onConfirm}>{confirm}</button>
        </div>
      </div>
    </div>
  );
}
