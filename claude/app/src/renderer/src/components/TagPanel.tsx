import { forwardRef, useEffect, useMemo, useState, type ReactNode } from "react";
import { STATE_TAGGED, type FrameInfo, type MasterTag, type Region, type Tag } from "../../../shared/types";
import { Icon } from "../theme/Icon";

interface Props {
  tags: Tag[]; // project tags (what VoTT stores)
  masterTags: MasterTag[] | null; // labels of the project's approach, if a master is applied
  frames: FrameInfo[]; // frames of the current clip
  regions: Region[]; // regions of the current frame
  activeTag: string | null;
  hotkeys: string[]; // hotkeys[i] = tag for key i+1 ("" if none)
  onPick: (name: string) => void;
  onAdd: (name: string) => void;
  onAssignKey: (key: string, name: string) => void; // key "0" removes the tag's key
  extra?: ReactNode; // small controls next to the "Tags" title (Hide labels)
}

export const TagPanel = forwardRef<HTMLInputElement, Props>(function TagPanel(
  { tags, masterTags, frames, regions, activeTag, hotkeys, onPick, onAdd, onAssignKey, extra },
  searchRef,
) {
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<string | null>(null); // tag waiting for a key

  // While assigning, the next key press goes to the tag (captured before the editor's shortcuts).
  useEffect(() => {
    if (!assigning) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (/^[0-9]$/.test(e.key)) onAssignKey(e.key, assigning);
      setAssigning(null);
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [assigning, onAssignKey]);

  const framesPerTag = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of frames) {
      if (f.state !== STATE_TAGGED) continue;
      for (const name of new Set(f.regions.flatMap((r) => r.tags))) m.set(name, (m.get(name) ?? 0) + 1);
    }
    return m;
  }, [frames]);

  const info = new Map((masterTags ?? []).map((t) => [t.acronym, t]));
  const order = new Map((masterTags ?? []).map((t, i) => [t.acronym, i]));
  const q = query.trim().toLowerCase();
  const matches = (t: Tag) =>
    !q || t.name.toLowerCase().includes(q) || (info.get(t.name)?.name.toLowerCase().includes(q) ?? false);
  const visible = tags.filter(matches);

  // One group per master category, in the order the master lists them.
  const categories = [...new Set((masterTags ?? []).map((t) => t.category))];
  const groups = masterTags
    ? [
        ...categories.map((c) => ({
          title: c,
          warn: false,
          items: visible.filter((t) => info.get(t.name)?.category === c).sort((a, b) => order.get(a.name)! - order.get(b.name)!),
        })),
        { title: "Not in label master", warn: true, items: visible.filter((t) => !info.has(t.name)) },
      ]
    : [{ title: "", warn: false, items: visible }];

  function row(t: Tag, warn: boolean) {
    const here = regions.filter((r) => r.tags.includes(t.name)).length;
    const key = hotkeys.indexOf(t.name);
    const full = info.get(t.name)?.name;
    return (
      <div
        key={t.name}
        className={`tag ${here ? "present" : ""} ${t.name === activeTag ? "active" : ""}`}
        title={`${full ?? t.name}${warn ? " — not in the label master" : ""}${key >= 0 ? ` (key ${key + 1})` : ""} · right-click: assign a key`}
        onClick={() => onPick(t.name)}
        onContextMenu={(e) => {
          e.preventDefault();
          setAssigning(t.name);
        }}
      >
        <span className="swatch" style={{ background: t.color }} />
        <span className="tag-name">
          {t.name}
          {warn && <span className="warn"> ⚠</span>}
        </span>
        {assigning === t.name ? (
          <span className="assigning">press 1–9 · 0 clears</span>
        ) : (
          key >= 0 && <kbd>{key + 1}</kbd>
        )}
        <span className="tag-count" title="regions in this frame · labelled frames in this clip">
          {here ? <b>{here}</b> : null}
          <small>{framesPerTag.get(t.name) ?? 0}</small>
        </span>
      </div>
    );
  }

  return (
    <aside className="tags">
      <div className="side-head">
        <h3>Tags</h3>
        {extra}
      </div>
      <input
        ref={searchRef}
        className="tag-search"
        placeholder="Search tag  ( / )"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && visible[0]) {
            onPick(visible[0].name);
            setQuery("");
            (e.target as HTMLInputElement).blur();
          } else if (e.key === "Escape") {
            setQuery("");
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {groups.map(
        (g) =>
          g.items.length > 0 && (
            <div key={g.title} className="tag-group">
              {g.title && <h4 className={g.warn ? "warn" : ""}>{g.title}</h4>}
              {g.items.map((t) => row(t, g.warn))}
            </div>
          ),
      )}
      {adding === null ? (
        <button className="add-tag" onClick={() => setAdding("")}>
          <Icon name="add" /> Add tag
        </button>
      ) : (
        <input
          autoFocus
          className="tag-search"
          placeholder="New tag acronym, Enter to add"
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          onBlur={() => setAdding(null)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && adding.trim()) {
              onAdd(adding.trim());
              setAdding(null);
            } else if (e.key === "Escape") setAdding(null);
          }}
        />
      )}
      <p className="hint small">
        Right-click a tag to give it a key (1–9).
        {masterTags && " ⚠ tags outside the master are allowed but flagged."}
      </p>
    </aside>
  );
});
