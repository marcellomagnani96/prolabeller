import { useState } from "react";
import type { Master, MasterReport } from "../../../shared/types";
import { call } from "../engine";
import { Icon } from "../theme/Icon";

/** The "Labels" section: import the master once, browse it by approach. */
export function Labels({ master, onMaster, onBack }: { master: Master | null; onMaster: (m: Master) => void; onBack: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [approach, setApproach] = useState<string | null>(master ? Object.keys(master.approaches)[0] : null);

  async function importMaster() {
    const path = await window.dialogs.openSpreadsheet("Import the label master (.xlsx)");
    if (!path) return;
    try {
      const m = await call<Master>("import_master", { path });
      await window.settings.setMaster(m);
      onMaster(m);
      setApproach(Object.keys(m.approaches)[0]);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const tags = master && approach ? master.approaches[approach] : [];
  return (
    <div className="home labels-page">
      <button onClick={onBack}><Icon name="home" /> Home</button>
      <h1>Labels</h1>
      {master ? (
        <p className="subtitle">
          {master.name} · version <code>{master.version}</code> · from {master.source}
        </p>
      ) : (
        <p className="subtitle">No label master yet. Import the Excel file with all the labels of every approach.</p>
      )}
      <button className="primary" onClick={importMaster}>
        <Icon name="import" /> {master ? "Import a new version…" : "Import label master…"}
      </button>
      {error && <div className="error">{error}</div>}
      {master && (
        <>
          <div className="approach-tabs">
            {Object.keys(master.approaches).map((a) => (
              <button key={a} className={a === approach ? "selected" : ""} onClick={() => setApproach(a)}>
                {a} <small>{master.approaches[a].length}</small>
              </button>
            ))}
          </div>
          <table className="label-table">
            <thead>
              <tr>
                <th />
                <th>Acronym</th>
                <th>Full name</th>
                <th>Category</th>
                <th>Key</th>
              </tr>
            </thead>
            <tbody>
              {tags.map((t) => (
                <tr key={t.acronym}>
                  <td>
                    <span className="swatch" style={{ background: t.color }} />
                  </td>
                  <td>
                    <b>{t.acronym}</b>
                  </td>
                  <td>{t.name}</td>
                  <td>{t.category}</td>
                  <td>{t.key ? <kbd>{t.key}</kbd> : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">
            To change labels, edit the Excel file (columns: approach, acronym, full name, category, color, key) and import
            it again. Each project records the master version it was labelled with; when you open a project set up with an older version, ProLabeller offers to update it. Keys are defaults: everyone can
            reassign them in the tag panel (right-click).
          </p>
        </>
      )}
    </div>
  );
}

/** Ask once which approach a project uses; its labels then appear in the tag panel. */
export function ApproachDialog({
  master,
  onChoose,
  onSkip,
}: {
  master: Master;
  onChoose: (approach: string) => void;
  onSkip: () => void;
}) {
  const names = Object.keys(master.approaches);
  const [approach, setApproach] = useState(names[0]);
  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h2>Which surgical approach is this video?</h2>
        <p>
          ProLabeller will add the approach's labels from the master ({master.name}, {master.version}) and use the
          master colours. Existing tags are never renamed or removed.
        </p>
        <select value={approach} onChange={(e) => setApproach(e.target.value)}>
          {names.map((n) => (
            <option key={n} value={n}>
              {n} ({master.approaches[n].length} labels)
            </option>
          ))}
        </select>
        <div className="modal-buttons">
          <button onClick={onSkip}><Icon name="skip" /> Not now</button>
          <button className="primary" onClick={() => onChoose(approach)}>
            <Icon name="accept" /> Use {approach}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The project was labelled with an older master: show what updating would change, and ask. */
export function MasterUpdateDialog({
  master,
  from,
  approach,
  report,
  onUpdate,
  onSkip,
}: {
  master: Master;
  from: string;
  approach: string;
  report: MasterReport;
  onUpdate: () => void;
  onSkip: () => void;
}) {
  const names = new Map(master.approaches[approach].map((t) => [t.acronym, t.name]));
  const list = (acronyms: string[]) => acronyms.map((a) => (names.has(a) ? `${a} (${names.get(a)})` : a)).join(", ");
  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h2>The label master has been updated</h2>
        <p>
          This project was set up with master version <code>{from}</code>; this computer has <code>{master.version}</code>{" "}
          ({master.name}). Updating the project ({approach}) would:
        </p>
        <ul>
          {report.added.length > 0 && (
            <li>
              add {report.added.length} label{report.added.length > 1 ? "s" : ""}: {list(report.added)}
            </li>
          )}
          {report.recolored.length > 0 && <li>change the colour of: {list(report.recolored)}</li>}
          {report.extra.length > 0 && <li>keep, flagged ⚠ as not in the master: {report.extra.join(", ")}</li>}
        </ul>
        <p className="hint">Tags are never renamed or removed, and existing regions are not touched.</p>
        <div className="modal-buttons">
          <button onClick={onSkip}><Icon name="skip" /> Not now</button>
          <button className="primary" onClick={onUpdate}>
            <Icon name="reload" /> Update this project
          </button>
        </div>
      </div>
    </div>
  );
}

/** First launch: who is labelling on this computer. */
export function Onboarding({ onDone }: { onDone: (initials: string) => void }) {
  const [initials, setInitials] = useState("");
  const ok = /^[A-Za-z]{2,4}$/.test(initials.trim());
  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h2>Welcome to ProLabeller</h2>
        <p>Your initials are stored with every region you draw (who labelled what) and in the time log.</p>
        <label>
          Initials
          <input
            autoFocus
            value={initials}
            maxLength={4}
            placeholder="e.g. MM"
            onChange={(e) => setInitials(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && ok && onDone(initials.trim().toUpperCase())}
          />
        </label>
        <div className="modal-buttons">
          <button className="primary" disabled={!ok} onClick={() => onDone(initials.trim().toUpperCase())}>
            <Icon name="start" /> Start
          </button>
        </div>
      </div>
    </div>
  );
}
