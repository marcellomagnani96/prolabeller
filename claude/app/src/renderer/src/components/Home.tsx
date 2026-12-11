import { approachChoices } from "../../../shared/masters";
import { useEffect, useRef, useState } from "react";
import type { AppSettings, Master, ProjectSummary, RecentProject, SecurityToken, SeedStatus } from "../../../shared/types";
import logoMark from "../assets/logo-mark.png";
import { call } from "../engine";
import { Icon } from "../theme/Icon";
import { command, onMenu, usePrefs } from "../prefs";

interface Props {
  masters: Master[];
  annotator: string;
  onOpened: (summary: ProjectSummary) => void;
  onCreated: (summary: ProjectSummary, token: SecurityToken) => void;
  onLabels: () => void;
}

export function Home({ masters, annotator, onOpened, onCreated, onLabels }: Props) {
  const [recent, setRecent] = useState<AppSettings["recentProjects"]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const { prefs } = usePrefs();
  const [version, setVersion] = useState("");
  const [seed, setSeed] = useState<SeedStatus | null>(null);
  useEffect(() => {
    void window.look?.version().then(setVersion);
    call<SeedStatus>("seed_status").then(setSeed, () => setSeed(null));
  }, []);
  const sam = !seed
    ? { tone: "", text: "Checking AI assistance…", tip: "" }
    : !seed.available
      ? { tone: "off", text: "AI assistance off · SAM not installed", tip: "The SAM tool and propagation are off. Polygon, Lasso and Grow still work." }
      : seed.state === "error"
        ? { tone: "bad", text: "AI assistance off · SAM could not start", tip: seed.error ?? "" }
        : {
            tone: "ok",
            text: `AI assistance ready · SAM${seed.device ? (seed.device === "cpu" ? " on CPU (slower)" : " on GPU") : ""}`,
            tip: "SAM draws a structure from a click and carries labels to the next frames.",
          };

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
      <div className="home-glow" />
      <div className="home-inner">
        <header className="home-head">
          <img className="home-logo" src={logoMark} alt="" />
          <div>
            <h1 className="home-name">ProLabeller</h1>
            <p className="home-tagline">Labelling software for AI training data</p>
          </div>
          <span className="spacer" />
          <div className="home-tools">
            <button className="ghost" onClick={() => command("tutorial")} title="Guided tour">
              <Icon name="tutorial" /> Tutorial
            </button>
            <button className="ghost" onClick={() => command("settings")} title="Settings (⌘,)">
              <Icon name="settings" /> Settings
            </button>
          </div>
        </header>

        <div className="home-actions">
          <button className="primary" disabled={busy} onClick={() => setCreating(true)} title="From a folder of videos">
            <Icon name="new-project" /> New project
          </button>
          <button disabled={busy} onClick={async () => open(await window.dialogs.openProject("Open a VoTT project (.vott file)"))} title="Select its .vott file (⌘O)">
            <Icon name="open-project" /> Open project…
          </button>
          <button className="labels-btn" onClick={onLabels} title={masters.length ? masters.map((m) => `${m.name}: ${Object.keys(m.approaches).join(", ")}`).join("\n") : "Import a label list"}>
            <Icon name="labels" /> Labels
          </button>
        </div>
        {error && <div className="error">{error}</div>}

        {recent.length > 0 ? (
          <section className="home-recent">
            <h2>Recent projects</h2>
            <div className="home-cards">
              {recent.slice(0, 6).map((p) => (
                <ProjectCard key={p.folder} project={p} disabled={busy} previews={prefs.homePreviews} onOpen={() => open(p.folder)} />
              ))}
            </div>
          </section>
        ) : (
          <p className="home-empty">No projects yet. Create one from a folder of videos, or open an existing VoTT project.</p>
        )}
      </div>

      <footer className="home-foot">
        <span className="sam-status" title={sam.tip}><i className={`dot ${sam.tone}`} />{sam.text}</span>
        <span>Labeller <b>{annotator}</b></span>
        <span>Label lists <b>{masters.length || "none"}</b></span>
        <span className="spacer" />
        <span className="version">Version <b className="num">{version}</b></span>
      </footer>
      {creating && <NewProjectDialog masters={masters} onCancel={() => setCreating(false)} onCreated={onCreated} />}
    </div>
  );
}

function ago(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days < 1 && new Date().getDate() === d.getDate()) return `today, ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  if (days < 2) return "yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

function ProjectCard({ project: p, disabled, previews, onOpen }: { project: RecentProject; disabled: boolean; previews: boolean; onOpen: () => void }) {
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    if (previews) void window.settings.getThumb(p.folder).then(setThumb);
  }, [p.folder, previews]);
  return (
    <button className="proj-card" disabled={disabled} onClick={onOpen} title={p.folder}>
      <div className="proj-thumb">
        {previews && thumb ? <img src={`data:image/jpeg;base64,${thumb}`} alt="" /> : <img className="proj-thumb-mark" src={logoMark} alt="" />}
      </div>
      <div className="proj-body">
        <b>{p.name}</b>
        <span className="muted">
          {p.clips !== undefined ? (
            <>
              <span className="num">{p.clips}</span> {p.clips === 1 ? "clip" : "clips"}, <span className="num">{p.labelled}</span> labelled frames
            </>
          ) : (
            "open it once to see its numbers"
          )}
        </span>
        <span className="muted">{ago(p.openedAt)}</span>
      </div>
    </button>
  );
}

function NewProjectDialog({
  masters,
  onCancel,
  onCreated,
}: {
  masters: Master[];
  onCancel: () => void;
  onCreated: (summary: ProjectSummary, token: SecurityToken) => void;
}) {
  const [name, setName] = useState("");
  const [source, setSource] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const choices = approachChoices(masters);
  const [choice, setChoice] = useState<string>(choices[0]?.key ?? ""); // "" = no labels
  const picked = choices.find((c) => c.key === choice);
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
        ...(picked ? { approach: picked.approach, master: picked.master } : {}),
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
          Labels (surgical approach)
          {choices.length ? (
            <select value={choice} onChange={(e) => setChoice(e.target.value)}>
              {choices.map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
              <option value="">No labels for now</option>
            </select>
          ) : (
            <span className="hint">No label list imported (Home → Labels): the project starts without tags.</span>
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
