// The keys of the editor's commands, changeable in Settings → Keyboard. One list drives the keyboard, the native menu,
// the button tooltips and the Shortcuts panel, so a changed key shows up everywhere.
// A key is written as a "combo": an optional "Shift+" and the key ("P", "Shift+P", "ArrowRight", "Space", "[").
// ⌘/Ctrl/⌥ combinations stay for the fixed menu commands (⌘Z, ⌘O…); 1–9 are the label keys; Esc, Tab and Enter
// keep their fixed meaning (cancel, confirm), except Enter and Delete that can go back to Accept and Reject.

export interface KeyCommand {
  id: string; // same id as the native menu item and the app-command event
  label: string;
  group: string;
  key: string; // default combo, "" = none
}

export const KEY_COMMANDS: KeyCommand[] = [
  { id: "prev", label: "Previous frame", group: "Move through the video", key: "ArrowLeft" },
  { id: "next", label: "Next frame", group: "Move through the video", key: "ArrowRight" },
  { id: "prev-labelled", label: "Previous labelled frame", group: "Move through the video", key: "Shift+ArrowLeft" },
  { id: "next-labelled", label: "Next labelled frame", group: "Move through the video", key: "Shift+ArrowRight" },
  { id: "second-back", label: "One second back", group: "Move through the video", key: "PageUp" },
  { id: "second-forward", label: "One second forward", group: "Move through the video", key: "PageDown" },
  { id: "first", label: "First frame", group: "Move through the video", key: "Home" },
  { id: "last", label: "Last frame", group: "Move through the video", key: "End" },
  { id: "play", label: "Play / pause", group: "Move through the video", key: "Space" },
  { id: "tool:select", label: "Select", group: "Tools", key: "S" },
  { id: "tool:polygon", label: "Polygon", group: "Tools", key: "D" },
  { id: "tool:lasso", label: "Lasso", group: "Tools", key: "L" },
  { id: "tool:sam", label: "SAM", group: "Tools", key: "A" },
  { id: "tool:grow", label: "Grow", group: "Tools", key: "G" },
  { id: "propagate-forward", label: "Propagate forward", group: "Propagation and review", key: "P" },
  { id: "propagate-back", label: "Propagate back", group: "Propagation and review", key: "Shift+P" },
  { id: "interval-start", label: "Interval start", group: "Propagation and review", key: "[" },
  { id: "interval-end", label: "Interval end", group: "Propagation and review", key: "]" },
  { id: "propagate-interval", label: "Propagate the interval", group: "Propagation and review", key: "" },
  { id: "accept", label: "Accept the frame", group: "Propagation and review", key: "Enter" },
  { id: "reject", label: "Reject the frame", group: "Propagation and review", key: "Delete" },
  { id: "toggle-labels", label: "Hide / show labels", group: "Labels and view", key: "H" },
  { id: "copy-forward", label: "Copy the last labelled frame", group: "Labels and view", key: "C" },
  { id: "copy-forward-active", label: "Copy only the active label", group: "Labels and view", key: "Shift+C" },
  { id: "search-label", label: "Search a label", group: "Labels and view", key: "/" },
  { id: "fit", label: "Fit the frame", group: "Labels and view", key: "F" },
];

const BY_ID = new Map(KEY_COMMANDS.map((c) => [c.id, c]));

/** The user's changes only: id -> combo ("" = no key). Missing ids keep their default. */
export type CommandKeys = Record<string, string>;

/** Every command's combo, defaults plus the user's changes. */
export function resolveKeys(custom: CommandKeys | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of KEY_COMMANDS) out[c.id] = custom && c.id in custom ? custom[c.id] : c.key;
  return out;
}

/** The command a combo runs, or null. */
export function commandFor(keys: Record<string, string>, combo: string | null): string | null {
  if (!combo) return null;
  for (const [id, k] of Object.entries(keys)) if (k === combo) return id;
  return null;
}

const NAMED = new Set([
  "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", "Enter", "Delete", "Escape", "Tab",
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
]);

/**
 * The combo of a key press; null with ⌘/Ctrl, for a modifier alone and for keys that cannot be used.
 * ⌥ counts only through the character it types: on an Italian keyboard "[" is ⌥è, and must still work.
 */
export function comboOf(e: Pick<KeyboardEvent, "key" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey">): string | null {
  if (e.metaKey || e.ctrlKey) return null;
  if (e.altKey && e.key.length !== 1) return null; // ⌥← and the like are not commands
  const shift = e.shiftKey ? "Shift+" : "";
  if (e.key === " ") return `${shift}Space`;
  if (e.key === "Backspace") return `${shift}Delete`; // the Mac "delete" key; Delete and Backspace are one key here
  if (NAMED.has(e.key)) return shift + e.key;
  if (e.key.length !== 1) return null; // Shift, Meta, Dead (accents being composed)…
  if (/^\p{L}$/u.test(e.key)) return shift + e.key.toUpperCase();
  return e.key; // digits and symbols: Shift is already in the character ("{", "?")
}

/** Why a combo cannot go on a command, or null when it can. */
export function refusal(id: string, combo: string): string | null {
  const bare = combo.replace(/^Shift\+/, "");
  if (/^[0-9]$/.test(combo)) return "1–9 are the label keys.";
  if (bare === "Escape" || bare === "Tab") return `${display(combo)} is kept for its usual meaning.`;
  if (bare === "Enter" && !(combo === "Enter" && id === "accept")) return "Enter confirms outlines; it can only be the Accept key.";
  if (bare === "Delete" && !(combo === "Delete" && id === "reject")) return "Delete removes regions and points; it can only be the Reject key.";
  return null;
}

/**
 * Put `combo` on command `id`. If another command had it, that command is left without a key (`moved`).
 * combo "" removes the key; keys equal to the default are not stored.
 */
export function setCommandKey(custom: CommandKeys, id: string, combo: string): { custom: CommandKeys; moved: string | null } {
  const keys = resolveKeys(custom);
  const moved = combo ? Object.keys(keys).find((other) => other !== id && keys[other] === combo) ?? null : null;
  const next: CommandKeys = { ...custom, [id]: combo };
  if (moved) next[moved] = "";
  for (const k of Object.keys(next)) if (BY_ID.get(k)?.key === next[k]) delete next[k];
  return { custom: next, moved };
}

const SYMBOLS: Record<string, string> = {
  ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", PageUp: "PgUp", PageDown: "PgDn",
};

/** How a combo is shown to the user: "⇧P", "←", "Space", "" for none. */
export function display(combo: string): string {
  if (!combo) return "";
  const shift = combo.startsWith("Shift+");
  const bare = shift ? combo.slice(6) : combo;
  return (shift ? "⇧" : "") + (SYMBOLS[bare] ?? bare);
}

/** The combo in Electron's accelerator syntax for the menu; undefined when the menu cannot show it. */
export function accelerator(combo: string): string | undefined {
  if (!combo) return undefined;
  const shift = combo.startsWith("Shift+");
  const bare = shift ? combo.slice(6) : combo;
  const named: Record<string, string> = { ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down", "+": "Plus" };
  const key = named[bare] ?? bare;
  if (key.length === 1 && !/^[\x21-\x7e]$/.test(key)) return undefined; // accented letters and the like
  return (shift ? "Shift+" : "") + key;
}

/** id -> accelerator for every command, for the native menu ("" = shown without a key). */
export function menuAccelerators(keys: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(keys).map(([id, k]) => [id, accelerator(k) ?? ""]));
}
