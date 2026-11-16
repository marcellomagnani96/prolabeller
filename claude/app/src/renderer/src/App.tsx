import { useCallback, useEffect, useState } from "react";
import type { Master, ProjectSummary, SecurityToken } from "../../shared/types";
import { Editor } from "./components/Editor";
import { Home } from "./components/Home";
import { Labels, Onboarding } from "./components/Labels";
import { TokenNotice } from "./components/TokenNotice";
import { call } from "./engine";

export function App() {
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [token, setToken] = useState<SecurityToken | null>(null);
  const [annotator, setAnnotator] = useState<string | null | undefined>(undefined); // undefined = loading
  const [master, setMaster] = useState<Master | null>(null);
  const [page, setPage] = useState<"home" | "labels">("home");

  useEffect(() => {
    window.settings.get().then((s) => {
      setAnnotator(s.annotator);
      setMaster(s.master);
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
    await window.settings.rememberProject(summary.folder, summary.name);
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
  if (annotator === null) {
    return (
      <Onboarding
        onDone={async (initials) => {
          await window.settings.setAnnotator(initials);
          setAnnotator(initials);
        }}
      />
    );
  }

  return (
    <>
      {!project && <div className="drag-strip" />}
      {project ? (
        <Editor project={project} setProject={setProject} master={master} annotator={annotator} onClose={() => setProject(null)} />
      ) : page === "labels" ? (
        <Labels master={master} onMaster={setMaster} onBack={() => setPage("home")} />
      ) : (
        <Home master={master} annotator={annotator} onOpened={opened} onCreated={created} onLabels={() => setPage("labels")} />
      )}
      {token && <TokenNotice token={token} onClose={() => setToken(null)} />}
    </>
  );
}
