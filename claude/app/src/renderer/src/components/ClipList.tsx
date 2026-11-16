import { STATE_TAGGED, type ProjectSummary } from "../../../shared/types";
import { Icon } from "../theme/Icon";

interface Props {
  project: ProjectSummary;
  selected: string;
  onSelect: (videoId: string) => void;
  onRelink: (videoId: string) => void;
}

function formatDuration(s: number | null): string {
  if (s === null) return "—";
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

export function ClipList({ project, selected, onSelect, onRelink }: Props) {
  return (
    <aside className="clips">
      <h3>Clips</h3>
      {project.videos.map((v) => {
        const tagged = (project.frames[v.id] ?? []).filter((f) => f.state === STATE_TAGGED).length;
        return (
          <div
            key={v.id}
            className={`clip ${v.id === selected ? "selected" : ""} ${v.exists ? "" : "missing"}`}
            onClick={() => onSelect(v.id)}
            title={v.path}
          >
            <div className="clip-name">{v.name}</div>
            <div className="clip-meta">
              {formatDuration(v.duration)} · {tagged} labelled
            </div>
            {!v.exists && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onRelink(v.id);
                }}
              >
                <Icon name="locate" /> Locate video…
              </button>
            )}
          </div>
        );
      })}
    </aside>
  );
}
