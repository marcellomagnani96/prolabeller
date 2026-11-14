// Shapes returned by the Python engine (engine/src/prolabeller/rpc.py).

export interface Tag {
  name: string;
  color: string;
}

export interface Point {
  x: number;
  y: number;
}

export interface Region {
  id: string;
  type: "POLYGON" | "RECTANGLE";
  tags: string[];
  boundingBox: { height: number; width: number; left: number; top: number };
  points: Point[];
}

/** VoTT asset states. */
export const STATE_VISITED = 1;
export const STATE_TAGGED = 2;

export interface FrameInfo {
  id: string;
  timestamp: number;
  state: number;
  regions: Region[];
}

export interface VideoInfo {
  id: string;
  name: string;
  path: string;
  exists: boolean;
  width: number;
  height: number;
  duration: number | null;
}

export interface ProjectSummary {
  name: string;
  folder: string;
  fps: number;
  security_token: string | null; // name of the VoTT token that encrypts this project
  approach: string | null; // surgical approach (from the ProLabeller sidecar)
  master: { name: string; version: string; source?: string } | null; // master applied to this project
  tags: Tag[];
  videos: VideoInfo[];
  frames: Record<string, FrameInfo[]>;
}

/** What applying a master to a project changes (from the engine's preview_master / set_project_approach). */
export interface MasterReport {
  added: string[]; // labels the project lacks
  recolored: string[]; // labels whose colour changes to the master's
  extra: string[]; // project tags not in the master: kept, flagged
}

export interface FrameImage {
  t: number;
  width: number;
  height: number;
  jpeg_b64: string;
}

export interface SecurityToken {
  name: string;
  key: string;
}

/** Errors cross the IPC boundary as data (Electron would drop the `code`). */
export type EngineReply = { ok: true; result: unknown } | { ok: false; message: string; code?: string };

export interface EngineApi {
  call(method: string, params?: Record<string, unknown>): Promise<EngineReply>;
}

export interface MasterTag {
  acronym: string;
  name: string;
  category: string; // free text from the master (Vessels, Dura, Instruments...)
  color: string;
  key: number | null; // default shortcut 1-9
}

export interface Master {
  name: string;
  source: string;
  version: string;
  approaches: Record<string, MasterTag[]>;
}

export interface DialogsApi {
  openFolder(title: string): Promise<string | null>;
  /** Pick a .vott file; resolves to the folder containing it. */
  openProject(title: string): Promise<string | null>;
  openVideo(title: string): Promise<string | null>;
  openSpreadsheet(title: string): Promise<string | null>;
}

/** State of the SAM seed service as the engine reports it (`seed_status`). */
export interface SeedStatus {
  available: boolean; // SAM weights installed
  sizes: string[]; // installed sizes, e.g. ["large", "base_plus"]
  size: string; // "auto" until loaded, then the size in use
  device: string | null; // "mps" | "cuda" | "cpu" once loaded
  state: "idle" | "loading" | "ready" | "error";
  error: string | null;
}

export interface SettingsApi {
  get(): Promise<AppSettings>;
  rememberProject(folder: string, name: string): Promise<void>;
  rememberToken(token: SecurityToken): Promise<void>;
  rememberRelink(projectFolder: string, videoId: string, path: string): Promise<void>;
  setAnnotator(initials: string): Promise<void>;
  setMaster(master: Master): Promise<void>;
  setKeymap(scope: string, keymap: Record<string, string>): Promise<void>;
  setSamSize(size: string): Promise<void>;
}

export interface AppSettings {
  recentProjects: { folder: string; name: string }[];
  tokens: SecurityToken[];
  relinks: Record<string, Record<string, string>>; // project folder -> video id -> local path
  annotator: string | null; // initials of the person using this computer
  master: Master | null; // label master imported on this computer
  keymaps: Record<string, Record<string, string>>; // approach -> key "1".."9" -> tag (personal shortcuts)
  samSize?: string; // SAM size chosen on this computer ("auto" by default)
  autoOpen?: string | null; // dev: PROLABELLER_OPEN
}
