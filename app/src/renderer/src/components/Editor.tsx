import { useCallback, useEffect, useMemo, useState } from "react";
import { STATE_TAGGED, type FrameInfo, type ProjectSummary, type SecurityToken } from "../../../shared/types";
import { frameCount, indexToTime, neighbourTagged, timeToIndex } from "../timeline";
import { useFrame } from "../useFrame";
import { ClipList } from "./ClipList";
import { TokenNotice } from "./TokenNotice";
import { FrameView } from "./FrameView";
import { TagPanel } from "./TagPanel";
import { Timeline } from "./Timeline";

interface Props {
  project: ProjectSummary;
  onChange: (p: ProjectSummary) => void;
  onClose: () => void;
}

export function Editor({ project, onChange, onClose }: Props) {
  const [videoId, setVideoId] = useState<string>(project.videos[0]?.id ?? "");
  const [index, setIndex] = useState(0);
  const [showRegions, setShowRegions] = useState(true);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [token, setToken] = useState<SecurityToken | null>(null);
  const [showToken, setShowToken] = useState(false);

  useEffect(() => {
    // Tokens are known only for projects created with ProLabeller on this computer.
    window.settings.get().then((s) => setToken(s.tokens.find((t) => t.name === project.security_token) ?? null));
  }, [project.security_token]);

  const video = project.videos.find((v) => v.id === videoId) ?? null;
  const fps = project.fps;
  const total = video?.duration ? frameCount(video.duration, fps) : 0;
  const t = indexToTime(index, fps);

  const framesByIndex = useMemo(() => {
    const m = new Map<number, FrameInfo>();
    for (const f of project.frames[videoId] ?? []) m.set(timeToIndex(f.timestamp, fps), f);
    return m;
  }, [project, videoId, fps]);
  const taggedIndexes = useMemo(
    () => [...framesByIndex.entries()].filter(([, f]) => f.state === STATE_TAGGED).map(([i]) => i).sort((a, b) => a - b),
    [framesByIndex],
  );
  const current = framesByIndex.get(index) ?? null;

  const { frame, error } = useFrame(video?.exists ? videoId : null, t, total > 0);

  const go = useCallback((i: number) => setIndex(Math.max(0, Math.min(total - 1, i))), [total]);

  const selectVideo = useCallback((id: string) => {
    setVideoId(id);
    setIndex(0);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      let handled = true;
      if (e.key === "ArrowRight" && e.shiftKey) {
        const n = neighbourTagged(taggedIndexes, index, +1);
        if (n !== null) go(n);
      } else if (e.key === "ArrowLeft" && e.shiftKey) {
        const n = neighbourTagged(taggedIndexes, index, -1);
        if (n !== null) go(n);
      } else if (e.key === "ArrowRight") go(index + 1);
      else if (e.key === "ArrowLeft") go(index - 1);
      else if (e.key === "PageDown") go(index + fps);
      else if (e.key === "PageUp") go(index - fps);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(total - 1);
      else if (e.key.toLowerCase() === "v") setShowRegions((s) => !s);
      else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, total, fps, taggedIndexes, go]);

  async function doExport() {
    setExporting(true);
    try {
      const r = await window.engine.call<{ path: string; count: number; previous: string | null }>("export");
      const kept = r.previous ? `\nThe previous export was kept in ${r.previous}` : "";
      const none = r.count === 0 ? "\nNo frame is labelled yet, so the export contains only the JSON." : "";
      setToast({ text: `Exported ${r.count} labelled frames to ${r.path}${none}${kept}` });
    } catch (e) {
      setToast({ text: (e as Error).message, error: true });
    } finally {
      setExporting(false);
    }
  }

  async function relink(id: string) {
    const path = await window.dialogs.openVideo("Locate the video file");
    if (!path) return;
    try {
      const summary = await window.engine.call<ProjectSummary>("relink_video", { video_id: id, path });
      await window.settings.rememberRelink(project.folder, id, path);
      onChange(summary);
    } catch (e) {
      setToast({ text: (e as Error).message, error: true });
    }
  }

  const regions = current?.regions ?? [];

  return (
    <div className="editor">
      <header className="toolbar">
        <button onClick={onClose} title="Back to home">
          ◂ Home
        </button>
        <span className="project-name">{project.name}</span>
        <span className="spacer" />
        {token && (
          <button onClick={() => setShowToken(true)} title="Security token needed to open this project in VoTT">
            VoTT token
          </button>
        )}
        <button onClick={() => setShowRegions((s) => !s)} title="Show/hide labels (V)">
          {showRegions ? "Hide labels" : "Show labels"}
        </button>
        <button className="primary" disabled={exporting} onClick={doExport} title="VoTT JSON export, only tagged frames">
          {exporting ? "Exporting…" : "Export"}
        </button>
      </header>

      <ClipList project={project} selected={videoId} onSelect={selectVideo} onRelink={relink} />

      <main className="stage">
        <div className={`frame-banner ${current?.state === STATE_TAGGED ? "tagged" : ""}`}>
          <span className="badge">{current?.state === STATE_TAGGED ? "LABELLED" : "UNLABELLED"}</span>
          <span>
            Frame {total ? index + 1 : 0} / {total}
          </span>
          <span>t = {t} s</span>
          <span>{regions.length} regions</span>
        </div>
        {!video?.exists ? (
          <div className="placeholder">
            Video not found on this computer.
            <button onClick={() => relink(videoId)}>Locate video…</button>
          </div>
        ) : (
          <FrameView frame={frame} video={video} regions={showRegions ? regions : []} tags={project.tags} />
        )}
        {error && <div className="error floating">{error}</div>}
        <Timeline total={total} index={index} tagged={taggedIndexes} onSeek={go} />
        <div className="shortcuts">
          ←/→ frame · Shift+←/→ labelled frame · PgUp/PgDn 1 s · Home/End · V labels
        </div>
      </main>

      <TagPanel tags={project.tags} regions={regions} frames={project.frames[videoId] ?? []} />

      {showToken && token && <TokenNotice token={token} onClose={() => setShowToken(false)} />}
      {toast && (
        <div className={`toast ${toast.error ? "error" : ""}`} onClick={() => setToast(null)}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
