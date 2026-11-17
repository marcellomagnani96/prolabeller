import { useEffect, useRef, useState } from "react";
import type { AppSettings, Master, ProjectSummary, SecurityToken } from "../../../shared/types";
import { call } from "../engine";
import { Icon } from "../theme/Icon";
import { command, onMenu } from "../prefs";

interface Props {
  master: Master | null;
  annotator: string;
  onOpened: (summary: ProjectSummary) => void;
  onCreated: (summary: ProjectSummary, token: SecurityToken) => void;
  onLabels: () => void;
}

export function Home({ master, annotator, onOpened, onCreated, onLabels }: Props) {
  const [recent, setRecent] = useState<AppSettings["recentProjects"]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    window.settings.get().then((s) => {
      setRecent(s.recentProjects);
      if (s.autoOpen) void open(s.autoOpen);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function open(folder: string | null) {
    if (!folder) return;
    setBusy(true);
    setError(null);
    try {
      onOpened(await call<ProjectSummary>("open_project", { folder }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const openRef = useRef(open);
  openRef.current = open;
  useEffect(
    () => onMenu(async (id) => {
      if (id === "open-project") openRef.current(await window.dialogs.openProject("Open a VoTT project (.vott file)"));
    }),
    [],
  );

  return (
    <div className="home">
      <div className="home-top">
        <h1>ProLabeller</h1>
        <span className="spacer" />
        <button className="ghost" onClick={() => command("tutorial")} title="Guided tour of the editor">
          <Icon name="tutorial" /> Tutorial
        </button>
        <button className="ghost" onClick={() => command("settings")} title="Settings (⌘,)">
          <Icon name="settings" /> Settings
        </button>
      </div>
      <p className="subtitle">
        VoTT-compatible labelling for intraoperative video · labelling as <b>{annotator}</b>
      </p>
      <div className="home-actions">
        <button className="big" disabled={busy} onClick={() => setCreating(true)}>
          <span className="big-title"><Icon name="new-project" /> New project</span>
          <span>from a folder of videos</span>
        </button>
        <button className="big" disabled={busy} onClick={async () => open(await window.dialogs.openProject("Open a VoTT project (.vott file)"))}>
          <span className="big-title"><Icon name="open-project" /> Open project</span>
          <span>select its .vott file</span>
        </button>
        <button className="big" onClick={onLabels}>
          <span className="big-title"><Icon name="labels" /> Labels</span>
          <span>{master ? `${master.name} · ${Object.keys(master.approaches).join(", ")}` : "import the label master"}</span>
        </button>
      </div>
      {error && <div className="error">{error}</div>}
      {recent.length > 0 && (
        <div className="recent">
          <h2>Recent projects</h2>
          {recent.map((p) => (
            <button key={p.folder} className="recent-item" disabled={busy} onClick={() => open(p.folder)} title={p.folder}>
              <strong><Icon name="folder" /> {p.name}</strong>
              <span>{p.folder}</span>
            </button>
          ))}
        </div>
      )}
      {creating && <NewProjectDialog master={master} onCancel={() => setCreating(false)} onCreated={onCreated} />}
    </div>
  );
}

function NewProjectDialog({
  master,
  onCancel,
  onCreated,
}: {
  master: Master | null;
  onCancel: () => void;
  onCreated: (summary: ProjectSummary, token: SecurityToken) => void;
}) {
  const [name, setName] = useState("");
  const [source, setSource] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const approaches = master ? Object.keys(master.approaches) : [];
  const [approach, setApproach] = useState<string>(approaches[0] ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const r = await call<{ summary: ProjectSummary; token: SecurityToken }>("create_project", {
        name: name.trim(),
        source_dir: source,
        target_dir: target,
        ...(approach ? { approach, master } : {}),
      });
      onCreated(r.summary, r.token);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h2>New project</h2>
        <label>
          Project name
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. case number" />
        </label>
        <label>
          Video folder (source)
          <div className="path-pick">
            <span>{source ?? "—"}</span>
            <button onClick={async () => setSource((await window.dialogs.openFolder("Folder with the videos")) ?? source)}>
              <Icon name="folder" /> Choose…
            </button>
          </div>
        </label>
        <label>
          Project folder (target)
          <div className="path-pick">
            <span>{target ?? "—"}</span>
            <button onClick={async () => setTarget((await window.dialogs.openFolder("Where to save the project")) ?? target)}>
              <Icon name="folder" /> Choose…
            </button>
          </div>
        </label>
        <label>
          Surgical approach
          {master ? (
            <select value={approach} onChange={(e) => setApproach(e.target.value)}>
              {approaches.map((a) => (
                <option key={a} value={a}>
                  {a} ({master.approaches[a].length} labels)
                </option>
              ))}
            </select>
          ) : (
            <span className="hint">No label master imported (Home → Labels): the project starts without tags.</span>
          )}
        </label>
        <p className="hint">All videos in the source folder become clips of the project. Frame extraction rate: 15 fps.</p>
        {error && <div className="error">{error}</div>}
        <div className="modal-buttons">
          <button onClick={onCancel}><Icon name="cancel" /> Cancel</button>
          <button className="primary" disabled={busy || !name.trim() || !source || !target} onClick={create}>
            <Icon name="add" /> Create
          </button>
        </div>
      </div>
    </div>
  );
}
