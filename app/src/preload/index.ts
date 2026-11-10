// The only bridge between the web UI and the rest of the system (contextIsolation + sandbox).
import { contextBridge, ipcRenderer } from "electron";
import type { DialogsApi, EngineApi, SecurityToken, SettingsApi } from "../shared/types";

const engine: EngineApi = {
  call: (method, params = {}) => ipcRenderer.invoke("engine:call", method, params),
};

const dialogs: DialogsApi = {
  openFolder: (title) => ipcRenderer.invoke("dialog:openFolder", title),
  openVideo: (title) => ipcRenderer.invoke("dialog:openVideo", title),
  openProject: (title) => ipcRenderer.invoke("dialog:openProject", title),
};

const settings: SettingsApi = {
  get: () => ipcRenderer.invoke("settings:get"),
  rememberProject: (folder, name) => ipcRenderer.invoke("settings:rememberProject", folder, name),
  rememberToken: (token: SecurityToken) => ipcRenderer.invoke("settings:rememberToken", token),
  rememberRelink: (folder, videoId, path) => ipcRenderer.invoke("settings:rememberRelink", folder, videoId, path),
};

contextBridge.exposeInMainWorld("engine", engine);
contextBridge.exposeInMainWorld("dialogs", dialogs);
contextBridge.exposeInMainWorld("settings", settings);
