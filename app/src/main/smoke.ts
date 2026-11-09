// Dev-only automated smoke run, enabled by PROLABELLER_SMOKE_DIR (and PROLABELLER_OPEN=<project folder>).
// Opens the project through the normal UI path, takes screenshots, sends keys, quits.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { BrowserWindow, app } from "electron";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function shot(win: BrowserWindow, dir: string, name: string) {
  const img = await win.webContents.capturePage();
  writeFileSync(join(dir, `${name}.png`), img.toPNG());
}

function key(win: BrowserWindow, keyCode: string, shift = false) {
  const modifiers: ("shift")[] = shift ? ["shift"] : [];
  win.webContents.sendInputEvent({ type: "keyDown", keyCode, modifiers });
  win.webContents.sendInputEvent({ type: "keyUp", keyCode, modifiers });
}

export async function runSmoke(win: BrowserWindow, dir: string) {
  await new Promise<void>((r) => win.webContents.once("did-finish-load", () => r()));
  await wait(2500);
  await shot(win, dir, "1-opened");
  for (let i = 0; i < 3; i++) {
    key(win, "Right", true);
    await wait(400);
  }
  await wait(800);
  await shot(win, dir, "2-third-labelled-frame");
  key(win, "Right");
  await wait(600);
  await shot(win, dir, "3-next-frame");
  app.quit();
}
