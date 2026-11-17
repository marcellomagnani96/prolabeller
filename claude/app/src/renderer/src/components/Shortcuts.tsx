import { useEffect } from "react";
import { Icon } from "../theme/Icon";
import { KEY_COMMANDS } from "../commandKeys";
import { command, useCommandKeys } from "../prefs";

// A string is a command whose key can be changed (Settings → Keyboard); a pair is a fixed key or a mouse gesture.
type Row = string | [string, string];
const GROUPS: [string, Row[]][] = [
  ["Move through the video", ["prev", "next", "prev-labelled", "next-labelled", "second-back", "second-forward", "first", "last", "play"]],
  ["Tools", ["tool:select", "tool:polygon", "tool:lasso", "tool:sam", "tool:grow"]],
  ["Select", [
    ["click", "select a region"], ["drag a vertex", "move it"], ["drag a small dot", "add a vertex"], ["⌥ click a vertex", "delete it"],
    ["Delete", "delete the selected region"], ["Esc", "deselect"],
  ]],
  ["Polygon", [["click", "add a vertex"], ["click the first vertex · Enter", "close the outline"], ["Delete", "remove the last vertex"], ["Esc", "cancel"]]],
  ["Lasso", [["hold and draw", "trace the outline; release to close"]]],
  ["SAM", [["click", "part of the structure"], ["⌥ click", "not part of it"], ["drag", "draw a box around it"], ["Enter", "confirm with the active label"], ["Delete", "take back the last click"], ["Esc", "cancel"]]],
  ["Grow", [["click", "inside the structure"], ["Tolerance slider", "widen / narrow"], ["Enter", "confirm"], ["Esc", "cancel"]]],
  ["Labels", [["1–9", "choose the active label"], "search-label", ["right-click a label", "give it a key"], "toggle-labels", "copy-forward", "copy-forward-active"]],
  ["Propagation and review", ["propagate-forward", "propagate-back", "interval-start", "interval-end", "propagate-interval", "accept", "reject"]],
  ["View and edit", [["scroll", "zoom"], ["⇧ drag", "move the image"], "fit", ["⌘Z · ⇧⌘Z", "undo · redo"], ["⌘/", "this panel"]]],
];

const LABELS = new Map(KEY_COMMANDS.map((c) => [c.id, c.label]));
/** "Previous frame" -> "previous frame", but "SAM" stays "SAM". */
const lowerFirst = (s: string) => (/^[A-Z][A-Z]/.test(s) ? s : s[0].toLowerCase() + s.slice(1));

/** Every command in one place (the "?" button, ⌘/, Help menu); replaces the old hint line under the video. */
export function Shortcuts({ onClose }: { onClose: () => void }) {
  const { keyOf } = useCommandKeys();
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape" || (e.key === "/" && e.metaKey)) (e.preventDefault(), e.stopImmediatePropagation(), onClose());
    };
    window.addEventListener("keydown", k, { capture: true });
    return () => window.removeEventListener("keydown", k, { capture: true });
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal shortcuts-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="lab-row">
          <h2><Icon name="keyboard" /> Shortcuts</h2>
          <span className="spacer" />
          <button onClick={() => (onClose(), command("settings-keyboard"))}><Icon name="settings" /> Change keys</button>
          <button onClick={onClose}><Icon name="reject" /> Close</button>
        </div>
        <div className="shortcut-grid">
          {GROUPS.map(([title, rows]) => (
            <section key={title}>
              <h4>{title}</h4>
              {rows.map((row) => {
                const [k, what] = typeof row === "string" ? [keyOf(row), lowerFirst(LABELS.get(row)!)] : row;
                return (
                  <div key={what} className="shortcut">{k ? <kbd>{k}</kbd> : <span className="muted">no key</span>}<span>{what}</span></div>
                );
              })}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

/** One-line reminder shown for a few seconds when a tool is chosen. */
export const TOOL_TIPS: Record<string, string> = {
  select: "Select: click a region · drag its vertices · Delete removes it",
  polygon: "Polygon: click the vertices · click the first one or Enter to close",
  lasso: "Lasso: hold the mouse and draw the outline · release to close",
  sam: "SAM: click on the structure (⌥ click = not part of it) · Enter confirms",
  grow: "Grow: click inside the structure · adjust Tolerance · Enter confirms",
};
