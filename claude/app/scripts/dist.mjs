// npm run dist: the Mac installer, ProLabeller-<version>.dmg, in ~/.cache/prolabeller/builds/<version>/.
// Everything inside: the app, a relocatable Python with the engine, both SAM weights, the third-party licences.
// Unsigned by Apple: ad-hoc signature only (needed on Apple silicon). Mac with M chip, macOS 12.3 or later.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Arch, build, Platform } from "electron-builder";
import { buildEngine } from "./build-engine.mjs";
import { writeNotices } from "./lib/notices.mjs";
import { APP_DIR, BUILDS, MODEL_FILES, MODELS_DIR, REPO_ROOT, STAGE } from "./lib/paths.mjs";

const missing = MODEL_FILES.filter((f) => !existsSync(join(MODELS_DIR, f)));
if (missing.length) {
  console.error(`SAM weights missing in ${MODELS_DIR}: ${missing.join(", ")}\nPut them there (see COMMANDS.md, "SAM weights (dev)") and run again.`);
  process.exit(1);
}
const { version } = JSON.parse(readFileSync(join(APP_DIR, "package.json"), "utf8"));

const engine = await buildEngine();
const notices = join(STAGE, "THIRD-PARTY-NOTICES.txt");
writeNotices(notices, join(engine, "lib", "python3.13", "site-packages"), APP_DIR);
execFileSync("npx", ["electron-vite", "build"], { cwd: APP_DIR, stdio: "inherit" });

const electronDist = join(APP_DIR, "node_modules", "electron", "dist"); // the licence files stay at this level, whatever the dev bundle is called
await build({
  projectDir: APP_DIR,
  targets: Platform.MAC.createTarget(["dmg"], Arch.arm64),
  config: {
    appId: "org.prolabeller.app",
    productName: "ProLabeller",
    copyright: "Marcello Magnani, Luca Zanuttini · GNU GPL v3.0",
    directories: { output: join(BUILDS, version), buildResources: "build" },
    files: ["out/**", "package.json"],
    asar: true,
    npmRebuild: false,
    extraResources: [
      { from: engine, to: "engine" },
      { from: MODELS_DIR, to: "models", filter: MODEL_FILES },
      { from: notices, to: "THIRD-PARTY-NOTICES.txt" },
      { from: join(electronDist, "LICENSES.chromium.html"), to: "LICENSES.chromium.html" },
      { from: join(electronDist, "LICENSE"), to: "LICENSE.electron.txt" },
      { from: join(REPO_ROOT, "LICENSE"), to: "LICENSE.txt" }, // ProLabeller's own GNU GPL v3.0
    ],
    mac: {
      target: "dmg",
      icon: "build/icon.png",
      category: "public.app-category.medical",
      identity: "-", // ad-hoc: no Apple Developer certificate (spec, Q3)
      hardenedRuntime: false,
      minimumSystemVersion: "12.3",
    },
    dmg: { title: "ProLabeller ${version}", artifactName: "ProLabeller-${version}.dmg" },
  },
});
console.log(`\nDone: ${join(BUILDS, version, `ProLabeller-${version}.dmg`)}`);
