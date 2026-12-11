// The label lists kept on this computer. Each imported file is one list, named after the file;
// importing a newer version of the same file (or recolouring a label) replaces that list.
// A project records the list and the approach it was created with, and keeps using that list.
import type { AppSettings, Master, StoredMaster } from "./types";

/** One entry per list name, newest first. Older settings kept every version and one "in use":
 *  for those, the version that was in use wins over the other versions of the same name. */
export function storedMasters(s: Pick<AppSettings, "master" | "masters">): StoredMaster[] {
  const list = s.masters ?? (s.master ? [{ master: s.master, addedAt: null, origin: "imported" }] : []);
  const preferred = s.master;
  const out: StoredMaster[] = [];
  for (const m of list) {
    if (out.some((o) => o.master.name === m.master.name)) continue;
    const pick = preferred && preferred.name === m.master.name ? (list.find((x) => x.master.version === preferred.version) ?? m) : m;
    out.push(pick);
  }
  return out;
}

/** The list a project uses: the one it was created with (by name), else the first list that has its approach. */
export function masterFor(masters: Master[], project: { approach: string | null; master: { name: string } | null }): Master | null {
  const approach = project.approach;
  if (!approach) return null;
  const has = (m: Master) => approach in m.approaches;
  return (project.master && masters.find((m) => m.name === project.master!.name && has(m))) || masters.find(has) || null;
}

/** Every (list, approach) pair, for the "which labels" menus. */
export function approachChoices(masters: Master[]): { key: string; master: Master; approach: string; label: string }[] {
  return masters.flatMap((m) =>
    Object.keys(m.approaches).map((a) => ({
      key: `${m.name}\u0000${a}`,
      master: m,
      approach: a,
      label: `${a} — ${m.name} (${m.approaches[a].length} labels)`,
    })),
  );
}
