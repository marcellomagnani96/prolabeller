import { useCallback, useState } from "react";
import type { ProjectSummary, SecurityToken } from "../../shared/types";
import { Editor } from "./components/Editor";
import { Home } from "./components/Home";
import { TokenNotice } from "./components/TokenNotice";

export function App() {
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [token, setToken] = useState<SecurityToken | null>(null);

  const opened = useCallback(async (summary: ProjectSummary) => {
    // Re-apply videos the user located on this machine before (projects store absolute paths).
    const settings = await window.settings.get();
    const relinks = settings.relinks[summary.folder] ?? {};
    for (const v of summary.videos) {
      if (!v.exists && relinks[v.id]) {
        try {
          summary = await window.engine.call<ProjectSummary>("relink_video", { video_id: v.id, path: relinks[v.id] });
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

  return (
    <>
      {project ? (
        <Editor project={project} onChange={setProject} onClose={() => setProject(null)} />
      ) : (
        <Home onOpened={opened} onCreated={created} />
      )}
      {token && <TokenNotice token={token} onClose={() => setToken(null)} />}
    </>
  );
}
