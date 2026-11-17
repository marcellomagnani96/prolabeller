import { useState } from "react";
import type { Master, MasterReport } from "../../../shared/types";
import { call } from "../engine";
import { Icon } from "../theme/Icon";

/** The "Labels" section: import the master once, browse it by approach. */
export function Labels({ master, onMaster, onBack }: { master: Master | null; onMaster: (m: Master) => void; onBack: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [approach, setApproach] = useState<string | null>(master ? Object.keys(master.approaches)[0] : null);

  async function importMaster() {
    const path = await window.dialogs.openSpreadsheet("Import the label master (.xlsx, .csv or .json)");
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

  async function saveTemplate() {
    const path = await window.dialogs.saveFile("Save a label master template", "label-master-template.xlsx");
    if (!path) return;
    try {
      await call("write_master_template", { path });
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
        <p className="subtitle">No label master yet.</p>
      )}
      <div className="master-help">
        <p>
          The <b>label master</b> is the list of structures you can label, one list per surgical approach. Every project
          uses one approach from it, so all labellers name the same structure the same way.
        </p>
        <p>
          Import it once from an <b>Excel (.xlsx)</b> or <b>CSV</b> file; a <b>JSON</b> list with the same columns also works,
          for masters written by a script. One row per label:
        </p>
        <table className="label-table master-cols">
          <tbody>
            <tr><td><code>approach</code></td><td>e.g. pterional, endoscopic</td></tr>
            <tr><td><code>acronym</code></td><td>the class name written in VoTT and in the export; do not rename it lightly</td></tr>
            <tr><td><code>full name</code></td><td>shown when you hover the label</td></tr>
            <tr><td><code>category</code></td><td>Vessels, Nerves, Dura, Bones, Brain, Instruments… (one group each)</td></tr>
            <tr><td><code>color</code></td><td>optional, like #5db300; empty = automatic</td></tr>
            <tr><td><code>key</code></td><td>optional, 1–9: the default shortcut</td></tr>
          </tbody>
        </table>
        <p>
          The <b>version</b> is a short code computed from the file's content: change one label and the code changes. Each
          project remembers the version it was made with; when you import a new one, projects made with the old version offer
          to update.
        </p>
      </div>
      <div className="labels-actions">
        <button className="primary" onClick={importMaster}>
          <Icon name="import" /> {master ? "Import a new version…" : "Import label master…"}
        </button>
        <button onClick={saveTemplate} title="An Excel file with the right columns and a few example rows">
          <Icon name="export" /> Download template
        </button>
      </div>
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
