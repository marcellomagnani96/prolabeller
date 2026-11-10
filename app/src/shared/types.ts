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
  tags: Tag[];
  videos: VideoInfo[];
  frames: Record<string, FrameInfo[]>;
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

export interface EngineApi {
  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
}

export interface DialogsApi {
  openFolder(title: string): Promise<string | null>;
  /** Pick a .vott file; resolves to the folder containing it. */
  openProject(title: string): Promise<string | null>;
  openVideo(title: string): Promise<string | null>;
}

export interface SettingsApi {
  get(): Promise<AppSettings>;
  rememberProject(folder: string, name: string): Promise<void>;
  rememberToken(token: SecurityToken): Promise<void>;
  rememberRelink(projectFolder: string, videoId: string, path: string): Promise<void>;
}

export interface AppSettings {
  recentProjects: { folder: string; name: string }[];
  tokens: SecurityToken[];
  relinks: Record<string, Record<string, string>>; // project folder -> video id -> local path
  autoOpen?: string | null; // dev: PROLABELLER_OPEN
}
