import { useEffect } from "react";
import { Icon } from "../theme/Icon";

const GROUPS: [string, [string, string][]][] = [
  ["Move through the video", [
    ["← / →", "previous / next frame"], ["⇧← / ⇧→", "previous / next labelled frame"], ["PgUp / PgDn", "one second back / forward"],
    ["Home / End", "first / last frame"], ["Space", "play / pause"],
  ]],
  ["Tools", [["S", "Select"], ["D", "Polygon"], ["L", "Lasso"], ["A", "SAM"], ["G", "Grow"]]],
  ["Select", [
    ["click", "select a region"], ["drag a vertex", "move it"], ["drag a small dot", "add a vertex"], ["⌥ click a vertex", "delete it"],
    ["Delete", "delete the selected region"], ["Esc", "deselect"],
  ]],
  ["Polygon", [["click", "add a vertex"], ["click the first vertex · Enter", "close the outline"], ["Backspace", "remove the last vertex"], ["Esc", "cancel"]]],
  ["Lasso", [["hold and draw", "trace the outline; release to close"]]],
  ["SAM", [["click", "part of the structure"], ["⌥ click", "not part of it"], ["drag", "draw a box around it"], ["Enter", "confirm with the active label"], ["Backspace", "take back the last click"], ["Esc", "cancel"]]],
  ["Grow", [["click", "inside the structure"], ["Tolerance slider", "widen / narrow"], ["Enter", "confirm"], ["Esc", "cancel"]]],
  ["Labels", [["1–9", "choose the active label"], ["/", "search a label"], ["right-click a label", "give it a key"], ["H", "hide / show labels"], ["C · ⇧C", "copy the last labelled frame (all · only the active label)"]]],
  ["Propagation and review", [
    ["P · ⇧P", "propagate forward · back"], ["[ · ]", "interval start · end"], ["Enter", "accept the frame"], ["Delete", "reject the frame"],
  ]],
  ["View and edit", [["scroll", "zoom"], ["⇧ drag", "move the image"], ["F", "fit the frame"], ["⌘Z · ⇧⌘Z", "undo · redo"], ["⌘/", "this panel"]]],
];

/** Every command in one place (the "?" button, ⌘/, Help menu); replaces the old hint line under the video. */
export function Shortcuts({ onClose }: { onClose: () => void }) {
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
          <button onClick={onClose}><Icon name="reject" /> Close</button>
        </div>
        <div className="shortcut-grid">
          {GROUPS.map(([title, rows]) => (
            <section key={title}>
              <h4>{title}</h4>
              {rows.map(([k, what]) => (
                <div key={k} className="shortcut"><kbd>{k}</kbd><span>{what}</span></div>
              ))}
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
