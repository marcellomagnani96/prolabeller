// The only bridge between the web UI and the rest of the system (contextIsolation + sandbox).
import { contextBridge, ipcRenderer } from "electron";
import type { DialogsApi, EngineApi, LookApi, SecurityToken, SettingsApi } from "../shared/types";

const engine: EngineApi = {
  call: (method, params = {}) => ipcRenderer.invoke("engine:call", method, params),
};

const dialogs: DialogsApi = {
  openFolder: (title) => ipcRenderer.invoke("dialog:openFolder", title),
  openVideo: (title) => ipcRenderer.invoke("dialog:openVideo", title),
  openProject: (title) => ipcRenderer.invoke("dialog:openProject", title),
  openSpreadsheet: (title) => ipcRenderer.invoke("dialog:openSpreadsheet", title),
  saveFile: (title, defaultName) => ipcRenderer.invoke("dialog:saveFile", title, defaultName),
};

const settings: SettingsApi = {
  get: () => ipcRenderer.invoke("settings:get"),
  rememberProject: (folder, name, stats) => ipcRenderer.invoke("settings:rememberProject", folder, name, stats),
  setThumb: (folder, jpegB64) => ipcRenderer.invoke("settings:setThumb", folder, jpegB64),
  getThumb: (folder) => ipcRenderer.invoke("settings:getThumb", folder),
  rememberToken: (token: SecurityToken) => ipcRenderer.invoke("settings:rememberToken", token),
  rememberRelink: (folder, videoId, path) => ipcRenderer.invoke("settings:rememberRelink", folder, videoId, path),
  setAnnotator: (initials) => ipcRenderer.invoke("settings:setAnnotator", initials),
  setMaster: (master, origin) => ipcRenderer.invoke("settings:setMaster", master, origin),
  removeMaster: (version) => ipcRenderer.invoke("settings:removeMaster", version),
  setKeymap: (scope, keymap) => ipcRenderer.invoke("settings:setKeymap", scope, keymap),
  setSamSize: (size) => ipcRenderer.invoke("settings:setSamSize", size),
  setPropagateN: (n) => ipcRenderer.invoke("settings:setPropagateN", n),
};

const look: LookApi = {
  platform: process.platform,
  version: () => ipcRenderer.invoke("app:version"),
  setVibrancy: (on) => ipcRenderer.invoke("look:setVibrancy", on),
  setTitleBarHeight: (px) => ipcRenderer.invoke("look:setTitleBarHeight", px),
  onFullscreen: (cb) => ipcRenderer.on("look:fullscreen", (_e, on: boolean) => cb(on)),
  onMenu: (cb) => ipcRenderer.on("menu:command", (_e, id: string) => cb(id)),
  setMenuKeys: (accelerators) => ipcRenderer.invoke("menu:setKeys", accelerators),
};

contextBridge.exposeInMainWorld("engine", engine);
contextBridge.exposeInMainWorld("dialogs", dialogs);
contextBridge.exposeInMainWorld("settings", settings);
contextBridge.exposeInMainWorld("look", look);
