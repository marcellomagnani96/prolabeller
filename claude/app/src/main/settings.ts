// Per-machine settings (recent projects, VoTT security tokens, moved-video locations),
// stored as JSON in Electron's userData folder. Never inside project folders.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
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

export function rememberProject(folder: string, name: string): void {
  const s = loadSettings();
  s.recentProjects = [{ folder, name }, ...s.recentProjects.filter((p) => p.folder !== folder)].slice(0, MAX_RECENT);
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

export function setMaster(master: Master): void {
  const s = loadSettings();
  s.master = master;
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
