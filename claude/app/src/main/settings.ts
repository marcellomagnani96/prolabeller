// Per-machine settings (recent projects, VoTT security tokens, moved-video locations),
// stored as JSON in Electron's userData folder. Never inside project folders.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { storedMasters } from "../shared/masters";
import type { AppSettings, Master, SecurityToken } from "../shared/types";

const MAX_RECENT = 10;

function file(): string {
  return join(app.getPath("userData"), "settings.json");
}

export function loadSettings(): AppSettings {
  const empty: AppSettings = { recentProjects: [], tokens: [], relinks: {}, annotator: null, master: null, keymaps: {} };
  if (!existsSync(file())) return empty;
  try {
    return { ...empty, ...JSON.parse(readFileSync(file(), "utf8")) };
  } catch {
    return empty;
  }
}

function save(s: AppSettings): void {
  const tmp = file() + ".tmp";
  writeFileSync(tmp, JSON.stringify(s, null, 2));
  renameSync(tmp, file());
}

export function rememberProject(folder: string, name: string, stats?: { clips: number; labelled: number }): void {
  const s = loadSettings();
  const entry = { folder, name, ...(stats ?? {}), openedAt: new Date().toISOString() };
  s.recentProjects = [entry, ...s.recentProjects.filter((p) => p.folder !== folder)].slice(0, MAX_RECENT);
  save(s);
}

export function rememberToken(token: SecurityToken): void {
  const s = loadSettings();
  s.tokens = [...s.tokens.filter((t) => t.name !== token.name), token];
  save(s);
}

export function rememberRelink(projectFolder: string, videoId: string, path: string): void {
  const s = loadSettings();
  s.relinks[projectFolder] = { ...(s.relinks[projectFolder] ?? {}), [videoId]: path };
  save(s);
}

export function setAnnotator(initials: string): void {
  const s = loadSettings();
  s.annotator = initials.trim().toUpperCase();
  save(s);
}

/** Keep a label list; a list with the same name (a newer version of the same file) is replaced. */
export function addMaster(master: Master, origin = "imported"): void {
  const s = loadSettings();
  const others = storedMasters(s).filter((m) => m.master.name !== master.name);
  s.masters = [{ master, addedAt: new Date().toISOString(), origin }, ...others];
  s.master = null; // no list is "in use" any more: each project uses its own
  save(s);
}

export function setKeymap(scope: string, keymap: Record<string, string>): void {
  const s = loadSettings();
  s.keymaps = { ...s.keymaps, [scope]: keymap };
  save(s);
}

export function setSamSize(size: string): void {
  const s = loadSettings();
  s.samSize = size;
  save(s);
}

export function setPropagateN(n: number): void {
  const s = loadSettings();
  s.propagateN = n;
  save(s);
}

// Home previews: one small JPEG per recent project, in userData/thumbs (never inside the project folder).
function thumbFile(folder: string): string {
  return join(app.getPath("userData"), "thumbs", createHash("sha1").update(folder).digest("hex") + ".jpg");
}

export function setThumb(folder: string, jpegB64: string): void {
  mkdirSync(join(app.getPath("userData"), "thumbs"), { recursive: true });
  writeFileSync(thumbFile(folder), Buffer.from(jpegB64, "base64"));
}

export function getThumb(folder: string): string | null {
  const f = thumbFile(folder);
  return existsSync(f) ? readFileSync(f).toString("base64") : null;
}

/** Remove a label list. Projects that used it keep their tags; they are just no longer grouped. */
export function removeMaster(name: string): void {
  const s = loadSettings();
  s.masters = storedMasters(s).filter((m) => m.master.name !== name);
  s.master = null;
  save(s);
}
