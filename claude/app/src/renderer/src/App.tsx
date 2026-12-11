import { useCallback, useEffect, useRef, useState } from "react";
import { STATE_TAGGED, type Master, type ProjectSummary, type SecurityToken } from "../../shared/types";
import { storedMasters } from "../../shared/masters";
import { Editor } from "./components/Editor";
import { Home } from "./components/Home";
import { Labels } from "./components/Labels";
import { Welcome } from "./components/Welcome";
import { TokenNotice } from "./components/TokenNotice";
import { call } from "./engine";
import { Settings, type Section } from "./components/Settings";
import { menuAccelerators } from "./commandKeys";
import { Shortcuts } from "./components/Shortcuts";
import { HOME_STEPS, Tutorial } from "./components/Tutorial";
import { command, onMenu, useCommandKeys, usePrefs } from "./prefs";
import { stepTextSize } from "./theme/theme";
import { useTheme } from "./theme/ThemeContext";

export function App() {
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [token, setToken] = useState<SecurityToken | null>(null);
  const [annotator, setAnnotator] = useState<string | null | undefined>(undefined); // undefined = loading
  const [masters, setMasters] = useState<Master[]>([]); // the label lists kept on this computer
  const reloadMasters = useCallback(async () => setMasters(storedMasters(await window.settings.get()).map((m) => m.master)), []);
  const [page, setPage] = useState<"home" | "labels">("home");
  const [panel, setPanel] = useState<"settings" | "shortcuts" | null>(null);
  const [settingsAt, setSettingsAt] = useState<Section>("appearance");
  const { keys } = useCommandKeys();
  useEffect(() => void window.look?.setMenuKeys(menuAccelerators(keys)), [keys]); // the menu shows the user's keys
  const [tourReady, setTourReady] = useState(false);
  const [homeTour, setHomeTour] = useState(false);
  const { setTheme } = useTheme();
  const { prefs, setPrefs } = usePrefs();

  // The tour points at the editor: start it a moment after a project is on screen.
  useEffect(() => {
    setTourReady(false);
    if (!project) return;
    const id = window.setTimeout(() => setTourReady(true), 900);
    return () => window.clearTimeout(id);
  }, [project]);

  const projectRef = useRef(project);
  projectRef.current = project;
  useEffect(
    () =>
      onMenu((id) => {
        if (id === "settings") (setSettingsAt("appearance"), setPanel("settings"));
        else if (id === "settings-keyboard") (setSettingsAt("keyboard"), setPanel("settings"));
        else if (id === "shortcuts") setPanel((p) => (p === "shortcuts" ? null : "shortcuts"));
        else if (id === "text-bigger") setTheme((t) => stepTextSize(t, 1));
        else if (id === "text-smaller") setTheme((t) => stepTextSize(t, -1));
        else if (id === "home") (setProject(null), setPage("home"));
        else if (id === "tutorial") {
          setPrefs((p) => ({ ...p, tutorialPending: true }));
          if (!projectRef.current) (setPage("home"), setHomeTour(true)); // Home first; the editor part follows on opening a project
        } else if (id === "open-project" && projectRef.current) {
          setProject(null); // Home handles the dialog
          window.setTimeout(() => command("open-project"), 50);
        }
      }),
    [setTheme, setPrefs],
  );
  // ⌘/ also on Home (in the editor the editor's own keys send it).
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!projectRef.current && e.metaKey && e.key === "/" && !document.querySelector(".modal-backdrop")) (e.preventDefault(), command("shortcuts"));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  useEffect(() => {
    window.settings.get().then((s) => {
      setAnnotator(s.annotator);
      setMasters(storedMasters(s).map((m) => m.master));
    });
  }, []);

  const opened = useCallback(async (summary: ProjectSummary) => {
    // Re-apply videos the user located on this machine before (projects store absolute paths).
    const settings = await window.settings.get();
    const relinks = settings.relinks[summary.folder] ?? {};
    for (const v of summary.videos) {
      if (!v.exists && relinks[v.id]) {
        try {
          summary = await call<ProjectSummary>("relink_video", { video_id: v.id, path: relinks[v.id] });
        } catch {
          /* file moved again: the clip list will show it as missing */
        }
      }
    }
    const labelled = Object.values(summary.frames).reduce((n, fs) => n + fs.filter((f) => f.state === STATE_TAGGED).length, 0);
    await window.settings.rememberProject(summary.folder, summary.name, { clips: summary.videos.length, labelled });
    setProject(summary);
  }, []);

  const created = useCallback(
    async (summary: ProjectSummary, newToken: SecurityToken) => {
      await window.settings.rememberToken(newToken);
      setToken(newToken);
      await opened(summary);
    },
    [opened],
  );

  if (annotator === undefined) return null;
  const welcome = annotator === null || !prefs.welcomeDone;

  return (
    <>
      {!project && <div className="drag-strip" />}
      {project ? (
        <Editor project={project} setProject={setProject} masters={masters} annotator={annotator ?? ""} onClose={() => setProject(null)} />
      ) : page === "labels" ? (
        <Labels onChange={reloadMasters} onBack={() => setPage("home")} />
      ) : (
        <Home masters={masters} annotator={annotator ?? ""} onOpened={opened} onCreated={created} onLabels={() => setPage("labels")} />
      )}
      {token && <TokenNotice token={token} onClose={() => setToken(null)} />}
      {panel === "settings" && (
        <Settings onClose={() => setPanel(null)} annotator={annotator} masters={masters} initialSection={settingsAt}
          onAnnotator={async (initials) => {
            await window.settings.setAnnotator(initials);
            setAnnotator(initials.toUpperCase());
          }} />
      )}
      {panel === "shortcuts" && <Shortcuts onClose={() => setPanel(null)} />}
      {welcome && !project && (
        <Welcome initials={annotator} onDone={async (initials, tour) => {
          await window.settings.setAnnotator(initials);
          setAnnotator(initials);
          setPrefs((p) => ({ ...p, welcomeDone: true, tutorialPending: tour }));
          if (tour) window.setTimeout(() => setHomeTour(true), 250);
        }} />
      )}
      {!project && homeTour && !welcome && !panel && page === "home" && <Tutorial steps={HOME_STEPS} onDone={() => setHomeTour(false)} />}
      {project && tourReady && prefs.tutorialPending && !panel && (
        <Tutorial onDone={() => setPrefs((p) => ({ ...p, tutorialPending: false }))} />
      )}
    </>
  );
}
