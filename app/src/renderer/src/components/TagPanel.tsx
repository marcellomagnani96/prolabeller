import { useMemo } from "react";
import { STATE_TAGGED, type FrameInfo, type Region, type Tag } from "../../../shared/types";

interface Props {
  tags: Tag[];
  regions: Region[]; // regions of the current frame
  frames: FrameInfo[]; // all frames of the current clip
}

export function TagPanel({ tags, regions, frames }: Props) {
  const framesPerTag = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of frames) {
      if (f.state !== STATE_TAGGED) continue;
      for (const name of new Set(f.regions.flatMap((r) => r.tags))) m.set(name, (m.get(name) ?? 0) + 1);
    }
    return m;
  }, [frames]);

  return (
    <aside className="tags">
      <h3>Tags</h3>
      {tags.map((t) => {
        const here = regions.filter((r) => r.tags.includes(t.name)).length;
        return (
          <div key={t.name} className={`tag ${here ? "present" : ""}`} title={t.name}>
            <span className="swatch" style={{ background: t.color }} />
            <span className="tag-name">{t.name}</span>
            <span className="tag-count" title="regions in this frame / labelled frames in this clip">
              {here || ""} <small>{framesPerTag.get(t.name) ?? 0}</small>
            </span>
          </div>
        );
      })}
    </aside>
  );
}
