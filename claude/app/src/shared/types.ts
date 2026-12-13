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

export type ReviewState = "todo" | "accepted" | "corrected" | "rejected";

/** Review of a propagated frame (sidecar only; VoTT never sees it). */
export interface Review {
  run: string;
  from: string; // frame id of the user frame it came from
  state: ReviewState;
  suspicious: string | null; // why it is suspicious, e.g. "ICA disappeared"
}

export interface FrameInfo {
  id: string;
  timestamp: number;
  state: number;
  regions: Region[];
  review?: Review | null;
}

export type PropagateMode = "frame" | "add" | "interval" | "promote";

export interface PropagationPlan {
  frames: number;
  longest: number; // frames in the longest stretch (warning above 30)
  tags: string[]; // tags on the frames it starts from
  missing?: string[]; // "add" mode: tags the frame next to the start does not have (ticked at first)
  stretches: [number, number][]; // [t first, t last]
}

export type PropagationRun = { run_id: string; frames: number; suspicious: number; ms: number } | { cancelled: true };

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
  export_unreviewed: boolean; // remembered export choice: include propagated frames not reviewed yet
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
  saveFile(title: string, defaultName: string): Promise<string | null>;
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
  rememberProject(folder: string, name: string, stats?: { clips: number; labelled: number }): Promise<void>;
  setThumb(folder: string, jpegB64: string): Promise<void>; // small preview for Home (this computer only)
  getThumb(folder: string): Promise<string | null>;
  rememberToken(token: SecurityToken): Promise<void>;
  rememberRelink(projectFolder: string, videoId: string, path: string): Promise<void>;
  setAnnotator(initials: string): Promise<void>;
  addMaster(master: Master, origin?: string): Promise<void>; // keeps it; replaces the list with the same name
  removeMaster(name: string): Promise<void>;
  setKeymap(scope: string, keymap: Record<string, string>): Promise<void>;
  setSamSize(size: string): Promise<void>;
  setPropagateN(n: number): Promise<void>;
}

export interface AppSettings {
  recentProjects: RecentProject[];
  tokens: SecurityToken[];
  relinks: Record<string, Record<string, string>>; // project folder -> video id -> local path
  annotator: string | null; // initials of the person using this computer
  master: Master | null; // old settings only: the list that was "in use" (see shared/masters.ts)
  masters?: StoredMaster[]; // the label lists kept on this computer, newest first (read them with storedMasters)
  keymaps: Record<string, Record<string, string>>; // approach -> key "1".."9" -> tag (personal shortcuts)
  samSize?: string; // SAM size chosen on this computer ("auto" by default)
  propagateN?: number; // N frames for P / Shift+P (10 by default)
  autoOpen?: string | null; // dev: PROLABELLER_OPEN
}

/** Window look (macOS title bar and translucency). */
export interface LookApi {
  platform: string;
  version(): Promise<string>;
  setVibrancy(on: boolean): Promise<void>;
  setTitleBarHeight(px: number): Promise<void>;
  onFullscreen(cb: (on: boolean) => void): void;
  onMenu(cb: (id: string) => void): void; // commands from the native menu
  setMenuKeys(accelerators: Record<string, string>): Promise<void>; // command id -> key shown in the menu ("" = none)
}

/** A project in Home's recent list; stats are those of the last time it was opened. */
export interface RecentProject {
  folder: string;
  name: string;
  clips?: number;
  labelled?: number;
  openedAt?: string; // ISO date
}

/** A label master kept in the "Uploaded label masters" list. */
export interface StoredMaster {
  master: Master;
  addedAt: string | null; // ISO date (null: imported before the list existed)
  origin: string; // "imported" or "edited in ProLabeller"
}
