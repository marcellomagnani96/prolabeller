// Dev-only automated smoke runs. Never active unless PROLABELLER_SMOKE_DIR is set.
//   PROLABELLER_OPEN=<project folder>  PROLABELLER_SMOKE_DIR=<screenshots>  [PROLABELLER_SMOKE=edit]
// Use PROLABELLER_USER_DATA=<dir> to keep the run's settings away from the real ones.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { BrowserWindow, app } from "electron";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function shot(win: BrowserWindow, dir: string, name: string) {
  const img = await win.webContents.capturePage();
  writeFileSync(join(dir, `${name}.png`), img.toPNG());
}

type Mod = "shift" | "meta";
function key(win: BrowserWindow, keyCode: string, modifiers: Mod[] = []) {
  win.webContents.sendInputEvent({ type: "keyDown", keyCode, modifiers });
  if (keyCode.length === 1 && modifiers.length === 0) win.webContents.sendInputEvent({ type: "char", keyCode });
  win.webContents.sendInputEvent({ type: "keyUp", keyCode, modifiers });
}

function mouse(win: BrowserWindow, type: "mouseDown" | "mouseUp" | "mouseMove", x: number, y: number) {
  win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 });
}

async function click(win: BrowserWindow, x: number, y: number) {
  mouse(win, "mouseMove", x, y);
  mouse(win, "mouseDown", x, y);
  mouse(win, "mouseUp", x, y);
  await wait(120);
}

/** Click the first button whose text contains `text` (DOM click, no coordinates needed). */
async function clickButton(win: BrowserWindow, text: string) {
  await win.webContents.executeJavaScript(
    `[...document.querySelectorAll("button")].find(b => b.textContent.includes(${JSON.stringify(text)}))?.click()`,
  );
  await wait(500);
}

/** Map relative image coordinates (0..1) to window coordinates of the frame canvas. */
async function canvasPoint(win: BrowserWindow, fx: number, fy: number) {
  const r = await win.webContents.executeJavaScript(
    `(() => { const b = document.querySelector(".frame-view svg").getBoundingClientRect(); return {x: b.x, y: b.y, w: b.width, h: b.height}; })()`,
  );
  const scale = Math.min(r.w / 1920, r.h / 1080);
  const ox = r.x + (r.w - 1920 * scale) / 2;
  const oy = r.y + (r.h - 1080 * scale) / 2;
  return { x: ox + fx * 1920 * scale, y: oy + fy * 1080 * scale };
}

async function editScenario(win: BrowserWindow, dir: string) {
  await shot(win, dir, "1-approach-dialog");
  await clickButton(win, "Use ");
  await wait(800);
  key(win, "1"); // first anatomy hotkey, switches to the polygon tool
  await wait(300);
  const poly = [
    [0.3, 0.45],
    [0.45, 0.4],
    [0.5, 0.6],
    [0.35, 0.68],
  ];
  for (const [x, y] of poly) {
    const p = await canvasPoint(win, x, y);
    await click(win, p.x, p.y);
  }
  const first = await canvasPoint(win, poly[0][0], poly[0][1]);
  await click(win, first.x, first.y); // close on the first vertex
  await wait(800);
  await shot(win, dir, "2-polygon");

  key(win, "3"); // another anatomy tag
  key(win, "L"); // lasso
  await wait(200);
  const c = { x: 0.65, y: 0.5 };
  let p = await canvasPoint(win, c.x + 0.06, c.y);
  mouse(win, "mouseMove", p.x, p.y);
  mouse(win, "mouseDown", p.x, p.y);
  for (let i = 1; i <= 60; i++) {
    const a = (i / 60) * 2 * Math.PI;
    p = await canvasPoint(win, c.x + 0.06 * Math.cos(a), c.y + 0.09 * Math.sin(a));
    mouse(win, "mouseMove", p.x, p.y);
    await wait(8);
  }
  mouse(win, "mouseUp", p.x, p.y);
  await wait(800);
  await shot(win, dir, "3-lasso");

  key(win, "PageDown"); // 1 s later
  await wait(900);
  key(win, "C"); // copy-forward
  await wait(900);
  await shot(win, dir, "4-copied");

  key(win, "S"); // select tool, select the polygon and drag a vertex
  const inside = await canvasPoint(win, 0.4, 0.53);
  await click(win, inside.x, inside.y);
  await wait(300);
  const v = await canvasPoint(win, 0.45, 0.4);
  const to = await canvasPoint(win, 0.52, 0.33);
  mouse(win, "mouseMove", v.x, v.y);
  mouse(win, "mouseDown", v.x, v.y);
  for (let i = 1; i <= 10; i++) mouse(win, "mouseMove", v.x + ((to.x - v.x) * i) / 10, v.y + ((to.y - v.y) * i) / 10);
  mouse(win, "mouseUp", to.x, to.y);
  await wait(900);
  await shot(win, dir, "5-vertex-moved");

  key(win, "Z", ["meta"]); // undo the vertex move
  await wait(900);
  await shot(win, dir, "6-undone");

  // right-click "Su" in the tag panel and give it key 2
  await win.webContents.executeJavaScript(
    `[...document.querySelectorAll(".tag")].find(t => t.querySelector(".tag-name")?.textContent.trim() === "Su")` +
      `?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }))`,
  );
  await wait(300);
  key(win, "2");
  await wait(600);
  await shot(win, dir, "7-key-assigned");
}

export async function runSmoke(win: BrowserWindow, dir: string) {
  await new Promise<void>((r) => win.webContents.once("did-finish-load", () => r()));
  await wait(2500);
  if (process.env.PROLABELLER_SMOKE === "edit") {
    await editScenario(win, dir);
  } else {
    await shot(win, dir, "1-opened");
    for (let i = 0; i < 3; i++) {
      key(win, "Right", ["shift"]);
      await wait(400);
    }
    await wait(800);
    await shot(win, dir, "2-third-labelled-frame");
    key(win, "Right");
    await wait(600);
    await shot(win, dir, "3-next-frame");
  }
  await wait(500);
  app.quit();
}
