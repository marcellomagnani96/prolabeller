import type { MasterTag } from "../../shared/types";

/** key ("1".."9") -> tag acronym. */
export type Keymap = Record<string, string>;

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** Default shortcuts: the master's `key` column, otherwise the first nine project tags. */
export function defaultKeymap(masterTags: MasterTag[] | null, projectTags: string[]): Keymap {
  const map: Keymap = {};
  if (masterTags?.some((t) => t.key)) {
    for (const t of masterTags) if (t.key) map[String(t.key)] = t.acronym;
  } else {
    projectTags.slice(0, 9).forEach((name, i) => (map[KEYS[i]] = name));
  }
  return map;
}

/** hotkeys[i] = tag for key i+1 ("" if none). A personal keymap replaces the default. */
export function resolveHotkeys(defaults: Keymap, personal: Keymap | undefined, projectTags: string[]): string[] {
  const map = personal ?? defaults;
  const present = new Set(projectTags);
  return KEYS.map((k) => (map[k] && present.has(map[k]) ? map[k] : ""));
}

/** Put `tag` on `key` (moving it away from any other key); key "0" removes the tag's key. */
export function assignKey(current: Keymap, key: string, tag: string): Keymap {
  const next: Keymap = {};
  for (const [k, v] of Object.entries(current)) if (v !== tag) next[k] = v;
  if (KEYS.includes(key)) next[key] = tag;
  return next;
}
