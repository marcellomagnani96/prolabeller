import { dirname, join } from "node:path";
import { BrowserWindow, app, dialog, ipcMain } from "electron";
import type { EngineReply, Master, SecurityToken } from "../shared/types";
import type { EngineClient } from "./engineClient";
import { startEngine } from "./engineProcess";
import { getThumb, loadSettings, rememberProject, removeMaster, setThumb, rememberRelink, rememberToken, setAnnotator, setKeymap, setMaster, setPropagateN, setSamSize } from "./settings";
import { buildMenu } from "./menu";
import { runSmoke } from "./smoke";

let engine: EngineClient;
let win: BrowserWindow | null = null;
let quitting = false;

function createWindow(): void {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: "#1e1f22",
    title: "ProLabeller",
    // macOS: the traffic lights sit inside the app's own top bar (no separate grey title bar).
    ...(process.platform === "darwin" ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 16, y: 15 } } : {}),
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // Full screen hides the traffic lights: the renderer drops the space kept for them.
  win.on("enter-full-screen", () => win?.webContents.send("look:fullscreen", true));
  win.on("leave-full-screen", () => win?.webContents.send("look:fullscreen", false));
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else win.loadFile(join(__dirname, "../renderer/index.html"));
  win.on("closed", () => (win = null));
}

function registerIpc(): void {
  ipcMain.handle("look:setVibrancy", (_e, on: boolean) => {
    if (process.platform !== "darwin" || !win) return;
    win.setVibrancy(on ? "sidebar" : null);
    win.setBackgroundColor(on ? "#00000000" : "#1e1f22");
  });
  ipcMain.handle("look:setTitleBarHeight", (_e, px: number) => {
    if (process.platform === "darwin" && win) win.setWindowButtonPosition({ x: 16, y: Math.max(6, Math.round((px - 16) / 2)) });
  });
  ipcMain.handle("engine:call", async (_e, method: string, params: Record<string, unknown>): Promise<EngineReply> => {
    try {
      return { ok: true, result: await engine.call(method, params) };
    } catch (err) {
      const e = err as Error & { code?: string };
      return { ok: false, message: e.message, code: e.code };
    }
  });

  ipcMain.handle("dialog:openFolder", async (_e, title: string) => {
    const r = await dialog.showOpenDialog(win!, { title, properties: ["openDirectory", "createDirectory"] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle("dialog:openProject", async (_e, title: string) => {
    const r = await dialog.showOpenDialog(win!, {
      title,
      properties: ["openFile"],
      filters: [{ name: "VoTT project", extensions: ["vott"] }],
    });
    return r.canceled ? null : dirname(r.filePaths[0]);
  });
  ipcMain.handle("dialog:saveFile", async (_e, title: string, defaultName: string) => {
    const r = await dialog.showSaveDialog(win!, { title, defaultPath: defaultName });
    return r.canceled ? null : r.filePath ?? null;
  });
  ipcMain.handle("dialog:openSpreadsheet", async (_e, title: string) => {
    const r = await dialog.showOpenDialog(win!, {
      title,
      properties: ["openFile"],
      filters: [{ name: "Label master (Excel, CSV, JSON)", extensions: ["xlsx", "csv", "json"] }],
    });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle("dialog:openVideo", async (_e, title: string) => {
    const r = await dialog.showOpenDialog(win!, {
      title,
      properties: ["openFile"],
      filters: [{ name: "Video", extensions: ["mp4", "mov", "m4v", "avi", "mkv", "webm"] }],
    });
    return r.canceled ? null : r.filePaths[0];
  });

  ipcMain.handle("settings:get", () => ({ ...loadSettings(), autoOpen: process.env.PROLABELLER_OPEN ?? null }));
  ipcMain.handle("settings:rememberProject", (_e, folder: string, name: string, stats?: { clips: number; labelled: number }) =>
    rememberProject(folder, name, stats));
  ipcMain.handle("settings:setThumb", (_e, folder: string, jpegB64: string) => setThumb(folder, jpegB64));
  ipcMain.handle("settings:getThumb", (_e, folder: string) => getThumb(folder));
  ipcMain.handle("app:version", () => app.getVersion());
  ipcMain.handle("settings:rememberToken", (_e, token: SecurityToken) => rememberToken(token));
  ipcMain.handle("settings:setAnnotator", (_e, initials: string) => setAnnotator(initials));
  ipcMain.handle("settings:setMaster", (_e, master: Master, origin?: string) => setMaster(master, origin));
  ipcMain.handle("settings:removeMaster", (_e, version: string) => removeMaster(version));
  ipcMain.handle("settings:setKeymap", (_e, scope: string, keymap: Record<string, string>) => setKeymap(scope, keymap));
  ipcMain.handle("settings:setSamSize", (_e, size: string) => setSamSize(size));
  ipcMain.handle("settings:setPropagateN", (_e, n: number) => setPropagateN(n));
  ipcMain.handle("settings:rememberRelink", (_e, folder: string, videoId: string, path: string) =>
    rememberRelink(folder, videoId, path),
  );
}

// Dev/test runs can keep their settings separate from the real ones.
if (process.env.PROLABELLER_USER_DATA) app.setPath("userData", process.env.PROLABELLER_USER_DATA);

app.whenReady().then(() => {
  engine = startEngine((code) => {
    if (code !== 0 && !quitting) {
      dialog.showErrorBox("ProLabeller engine stopped", `The Python engine exited (code ${code}). Please restart ProLabeller.`);
    }
  }).client;
  registerIpc();
  // Development: show the app icon in the Dock (the packaged app gets it from the bundle).
  if (!app.isPackaged && process.platform === "darwin") app.dock?.setIcon(join(__dirname, "../../build/icon.png"));
  // ProLabeller → About ProLabeller (licence line to be updated once the licence is chosen).
  app.setAboutPanelOptions({
    applicationName: "ProLabeller",
    applicationVersion: app.getVersion(),
    copyright: "© 2026 Marcello Magnani. All rights reserved.",
    authors: ["Marcello Magnani", "Luca Zanuttini"],
    credits:
      "Authors: Marcello Magnani, Luca Zanuttini\n\nOriginally developed for the AENEAS Project.\n" +
      "Staartjes VE, Sarwin G, Carretta A, et al. AENEAS Project: Live Image-Based Navigation and Roadmap Generation in " +
      "Endoscopic Neurosurgery Using Machine Vision. Oper Neurosurg. 2025;30(1):1-7. doi:10.1227/ons.0000000000001583",
  });
  createWindow();
  buildMenu(() => win);
  if (process.env.PROLABELLER_SMOKE_DIR && win) void runSmoke(win, process.env.PROLABELLER_SMOKE_DIR);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("before-quit", () => (quitting = true));
app.on("window-all-closed", () => app.quit());

