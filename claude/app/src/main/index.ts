import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { BrowserWindow, app, dialog, ipcMain, shell } from "electron";
import type { EngineReply, Master, SecurityToken } from "../shared/types";
import type { EngineClient } from "./engineClient";
import { startEngine } from "./engineProcess";
import { LogFile } from "./log";
import { getThumb, loadSettings, rememberProject, removeMaster, setThumb, rememberRelink, rememberToken, setAnnotator, setKeymap, setMaster, setPropagateN, setSamSize } from "./settings";
import { buildMenu, setMenuKeys } from "./menu";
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
  ipcMain.handle("menu:setKeys", (_e, accelerators: Record<string, string>) => setMenuKeys(accelerators));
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
else if (!app.isPackaged) useDevUserData();

app.setAppLogsPath(); // ~/Library/Logs/<app name>: ProLabeller, or ProLabeller Dev in development
const log = new LogFile(app.getPath("logs"));
log.write(`ProLabeller ${app.getVersion()} starting (${app.isPackaged ? "installed" : "development"}, macOS ${process.getSystemVersion()})`);
process.on("uncaughtException", (e) => {
  log.write(`[app] uncaught: ${e.stack ?? e.message}`);
  if (app.isReady()) dialog.showErrorBox("ProLabeller error", "Something went wrong. Help → Show Log Files has the details; please send prolabeller.log.");
});
process.on("unhandledRejection", (reason) => log.write(`[app] unhandled rejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`));

/**
 * The development app is "ProLabeller Dev", with its own settings folder, so trials never touch the installed app's
 * settings. The first time, it starts from a copy of the current ones (recent projects, label masters, look, keys).
 */
function useDevUserData(): void {
  app.setName("ProLabeller Dev");
  const real = join(app.getPath("appData"), "ProLabeller");
  const dev = join(app.getPath("appData"), "ProLabeller Dev");
  if (!existsSync(dev) && existsSync(real)) {
    mkdirSync(dev, { recursive: true });
    for (const keep of ["settings.json", "thumbs", "Local Storage"]) {
      if (existsSync(join(real, keep))) cpSync(join(real, keep), join(dev, keep), { recursive: true });
    }
  }
  app.setPath("userData", dev);
}

/** ProLabeller → Third-Party Licences…: the list built with the installer, in a plain text window. */
function showNotices(): void {
  if (!app.isPackaged) {
    void dialog.showMessageBox({ message: "Third-party licences", detail: "The list is built with the installer (npm run dist) and shown in the installed app." });
    return;
  }
  const file = join(process.resourcesPath, "THIRD-PARTY-NOTICES.txt");
  if (!existsSync(file)) {
    log.write(`[app] THIRD-PARTY-NOTICES.txt is missing: ${file}`);
    void dialog.showMessageBox({ message: "Third-party licences", detail: "The licence list is missing from this installation. Please reinstall ProLabeller." });
    return;
  }
  const w = new BrowserWindow({ width: 760, height: 640, title: "Third-Party Licences", parent: win ?? undefined });
  void w.loadFile(file);
}

app.whenReady().then(() => {
  engine = startEngine((code) => {
    if (code !== 0 && !quitting) {
      dialog.showErrorBox("ProLabeller engine stopped", `The Python engine exited (code ${code}). Please restart ProLabeller.`);
    }
  }, (text) => log.write(text), (message) =>
    dialog.showErrorBox("ProLabeller engine could not start", `${message}\n\nHelp → Show Log Files has the details.`)).client;
  registerIpc();
  // Development: show the app icon in the Dock (the packaged app gets it from the bundle).
  if (!app.isPackaged && process.platform === "darwin") app.dock?.setIcon(join(__dirname, "../../build/icon.png"));
  // ProLabeller → About ProLabeller: authors and licence only.
  app.setAboutPanelOptions({
    applicationName: "ProLabeller",
    applicationVersion: app.getVersion(),
    copyright: "Licensed under the GNU General Public License v3.0",
    authors: ["Marcello Magnani", "Luca Zanuttini"],
    credits: "By Marcello Magnani and Luca Zanuttini",
  });
  createWindow();
  buildMenu(() => win, {
    showLogs: () => void shell.openPath(app.getPath("logs")),
    showNotices,
  });
  if (process.env.PROLABELLER_SMOKE_DIR && win) void runSmoke(win, process.env.PROLABELLER_SMOKE_DIR);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("before-quit", () => (quitting = true));
app.on("window-all-closed", () => app.quit());

