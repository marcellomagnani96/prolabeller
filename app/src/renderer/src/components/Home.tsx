import { useEffect, useState } from "react";
import type { AppSettings, ProjectSummary, SecurityToken } from "../../../shared/types";

interface Props {
  onOpened: (summary: ProjectSummary) => void;
  onCreated: (summary: ProjectSummary, token: SecurityToken) => void;
}

export function Home({ onOpened, onCreated }: Props) {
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
      onOpened(await window.engine.call<ProjectSummary>("open_project", { folder }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="home">
      <h1>ProLabeller</h1>
      <p className="subtitle">VoTT-compatible labelling for intraoperative video</p>
      <div className="home-actions">
        <button className="big" disabled={busy} onClick={() => setCreating(true)}>
          New project
          <span>from a folder of videos</span>
        </button>
        <button className="big" disabled={busy} onClick={async () => open(await window.dialogs.openFolder("Open VoTT project folder"))}>
          Open project
          <span>a folder containing a .vott file</span>
        </button>
      </div>
      {error && <div className="error">{error}</div>}
      {recent.length > 0 && (
        <div className="recent">
          <h2>Recent projects</h2>
          {recent.map((p) => (
            <button key={p.folder} className="recent-item" disabled={busy} onClick={() => open(p.folder)} title={p.folder}>
              <strong>{p.name}</strong>
              <span>{p.folder}</span>
            </button>
          ))}
        </div>
      )}
      {creating && <NewProjectDialog onCancel={() => setCreating(false)} onCreated={onCreated} />}
    </div>
  );
}

function NewProjectDialog({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (summary: ProjectSummary, token: SecurityToken) => void;
}) {
  const [name, setName] = useState("");
  const [source, setSource] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const r = await window.engine.call<{ summary: ProjectSummary; token: SecurityToken }>("create_project", {
        name: name.trim(),
        source_dir: source,
        target_dir: target,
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
              Choose…
            </button>
          </div>
        </label>
        <label>
          Project folder (target)
          <div className="path-pick">
            <span>{target ?? "—"}</span>
            <button onClick={async () => setTarget((await window.dialogs.openFolder("Where to save the project")) ?? target)}>
              Choose…
            </button>
          </div>
        </label>
        <p className="hint">All videos in the source folder become clips of the project. Frame extraction rate: 15 fps.</p>
        {error && <div className="error">{error}</div>}
        <div className="modal-buttons">
          <button onClick={onCancel}>Cancel</button>
          <button className="primary" disabled={busy || !name.trim() || !source || !target} onClick={create}>
            Create
          </button>
        </div>
      </div>
    </div>
  );
}
