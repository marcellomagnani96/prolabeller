import { useEffect, useRef, useState } from "react";
import type { Master, MasterReport, StoredMaster } from "../../../shared/types";
import { call } from "../engine";
import { Icon } from "../theme/Icon";

/** The "Labels" section: import label masters, see the uploaded ones, recolour labels. */
export function Labels({ master, onMaster, onBack }: { master: Master | null; onMaster: (m: Master) => void; onBack: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [list, setList] = useState<StoredMaster[]>([]);
  const [help, setHelp] = useState(false);
  const [open, setOpen] = useState<string | null>(null); // every master starts collapsed

  const reload = () => window.settings.get().then((s) => setList(s.masters ?? (s.master ? [{ master: s.master, addedAt: null, origin: "imported" }] : [])));
  useEffect(() => void reload(), []);

  async function use(m: Master, origin?: string) {
    await window.settings.setMaster(m, origin);
    onMaster(m);
    setOpen(m.version);
    await reload();
  }

  async function importMaster() {
    const path = await window.dialogs.openSpreadsheet("Import a label master (.xlsx, .csv or .json)");
    if (!path) return;
    try {
      await use(await call<Master>("import_master", { path }));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function saveFile(what: "template" | Master) {
    const name = what === "template" ? "label-master-template.xlsx" : `${what.name}-${what.version}.xlsx`;
    const path = await window.dialogs.saveFile(what === "template" ? "Save a label master template" : "Save the label master as Excel", name);
    if (!path) return;
    try {
      if (what === "template") await call("write_master_template", { path });
      else await call("save_master_xlsx", { master: what, path });
      setNotice(`Saved ${path.split("/").pop()}`);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function recolor(m: Master, approach: string, acronym: string, color: string) {
    try {
      // A new colour is a new version: it becomes the one in use, and projects offer to update when opened.
      await use(await call<Master>("recolor_master", { master: m, approach, acronym, color }), "edited in ProLabeller");
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="home labels-page">
      <button className="small" onClick={onBack}><Icon name="home" /> Home</button>
      <h1>Labels</h1>
      <p className="subtitle">The structures you can label, one list per surgical approach.</p>

      <div className="labels-actions">
        <button className="primary" onClick={importMaster}>
          <Icon name="import" /> Import label master…
        </button>
        <button onClick={() => void saveFile("template")} title="An Excel file with the right columns and a few example rows">
          <Icon name="export" /> Download template
        </button>
        <span className="spacer" />
        <button className="ghost" onClick={() => setHelp((h) => !h)}>
          <Icon name={help ? "collapse" : "help"} /> How it works
        </button>
      </div>
      {error && <div className="error">{error}</div>}
      {notice && <p className="hint" onClick={() => setNotice(null)}>{notice}</p>}

      {help && (
        <div className="master-help">
          <p>
            A <b>label master</b> is a file with one row per label. Every project picks one approach from it, so everyone
            names the same structure the same way. Use Excel or CSV (or JSON, for masters written by a script):
          </p>
          <table className="label-table master-cols">
            <tbody>
              <tr><td><code>approach</code></td><td>pterional, endoscopic…</td></tr>
              <tr><td><code>acronym</code></td><td>the name saved with every region and in the exported dataset</td></tr>
              <tr><td><code>full name</code></td><td>shown when you point at the label</td></tr>
              <tr><td><code>category</code></td><td>Vessels, Nerves, Dura… (labels are grouped by it)</td></tr>
              <tr><td><code>color</code></td><td>optional: a name such as red, light blue, dark green, or a code; empty = automatic</td></tr>
              <tr><td><code>key</code></td><td>optional: 1–9, the default shortcut</td></tr>
            </tbody>
          </table>
          <p>
            To change a colour, click it in the list below. Every change, here or in the file, makes a new <b>version</b> (a
            short code); projects made with an older version offer to update when you open them.
          </p>
        </div>
      )}

      <h2 className="labels-list-title">Uploaded label masters</h2>
      {list.length === 0 && <p className="muted">None yet. Import one, or start from the template.</p>}
      {list.map((s) => (
        <MasterRow key={s.master.version} stored={s} inUse={s.master.version === master?.version} open={open === s.master.version}
          onToggle={() => setOpen(open === s.master.version ? null : s.master.version)}
          onUse={() => void use(s.master)} onRemove={async () => (await window.settings.removeMaster(s.master.version), await reload())}
          onSave={() => void saveFile(s.master)} onRecolor={(a, acr, c) => void recolor(s.master, a, acr, c)} />
      ))}
    </div>
  );
}

/** A colour swatch that opens the system colour picker; the choice is saved once, when the picker closes. */
function ColorPick({ color, disabled, onPick }: { color: string; disabled: boolean; onPick: (color: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState(color);
  const pick = useRef(onPick);
  pick.current = onPick;
  useEffect(() => setShown(color), [color]);
  useEffect(() => {
    const el = input.current!;
    const done = () => el.value.toLowerCase() !== color.toLowerCase() && pick.current(el.value); // native "change" = picker closed
    el.addEventListener("change", done);
    return () => el.removeEventListener("change", done);
  }, [color]);
  return (
    <>
      <span className="swatch" style={{ background: shown }} />
      <input ref={input} type="color" defaultValue={color} disabled={disabled} onInput={(e) => setShown(e.currentTarget.value)} />
    </>
  );
}

function MasterRow(p: {
  stored: StoredMaster; inUse: boolean; open: boolean; onToggle: () => void; onUse: () => void; onRemove: () => void;
  onSave: () => void; onRecolor: (approach: string, acronym: string, color: string) => void;
}) {
  const m = p.stored.master;
  const approaches = Object.keys(m.approaches);
  const [approach, setApproach] = useState(approaches[0]);
  const added = p.stored.addedAt ? new Date(p.stored.addedAt).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : "";
  return (
    <div className={`master-row ${p.open ? "open" : ""}`}>
      <div className="master-head" onClick={p.onToggle}>
        <Icon name={p.open ? "collapse" : "prop-forward"} />
        <div className="master-title">
          <b>{m.name}</b> {p.inUse && <span className="in-use">In use</span>}
          <div className="muted small">
            version <code>{m.version}</code> · {p.stored.origin === "imported" ? `from ${m.source}` : p.stored.origin}
            {added && ` · ${added}`}
          </div>
        </div>
        <span className="muted small">{approaches.map((a) => `${a} ${m.approaches[a].length}`).join(" · ")}</span>
        <div className="master-actions" onClick={(e) => e.stopPropagation()}>
          {!p.inUse && <button className="small" onClick={p.onUse} title="Projects will use this version"><Icon name="accept" /> Use this one</button>}
          <button className="small ghost" onClick={p.onSave} title="Save as an Excel file, e.g. to share with the team"><Icon name="export" /> Save as Excel…</button>
          {!p.inUse && <button className="small ghost" onClick={p.onRemove} title="Remove from this list"><Icon name="reject" /> Remove</button>}
        </div>
      </div>
      {p.open && (
        <div className="master-body">
          {approaches.length > 1 && (
            <div className="approach-tabs">
              {approaches.map((a) => (
                <button key={a} className={a === approach ? "selected" : ""} onClick={() => setApproach(a)}>
                  {a} <small>{m.approaches[a].length}</small>
                </button>
              ))}
            </div>
          )}
          <table className="label-table">
            <thead>
              <tr><th title="Click a colour to change it">Colour</th><th>Acronym</th><th>Full name</th><th>Category</th><th>Key</th></tr>
            </thead>
            <tbody>
              {m.approaches[approach].map((t) => (
                <tr key={t.acronym}>
                  <td>
                    <label className="swatch-pick" title={p.inUse ? "Click to change the colour" : "Use this version to change its colours"}>
                      <ColorPick color={t.color} disabled={!p.inUse} onPick={(c) => p.onRecolor(approach, t.acronym, c)} />
                    </label>
                  </td>
                  <td><b>{t.acronym}</b></td>
                  <td>{t.name}</td>
                  <td>{t.category}</td>
                  <td>{t.key ? <kbd>{t.key}</kbd> : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
