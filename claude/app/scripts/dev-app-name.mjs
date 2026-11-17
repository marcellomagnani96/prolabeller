// macOS development only: the app runs inside node_modules' Electron.app, whose name ("Electron") macOS shows in
// the menu bar and the Dock. Rename that bundle to ProLabeller. Runs after every npm install (postinstall).
// The packaged app takes its name from productName and does not need this.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

if (process.platform !== "darwin") process.exit(0);
const plist = fileURLToPath(new URL("../node_modules/electron/dist/Electron.app/Contents/Info.plist", import.meta.url));
if (!existsSync(plist)) process.exit(0);
for (const key of ["CFBundleName", "CFBundleDisplayName"]) {
  execFileSync("/usr/libexec/PlistBuddy", ["-c", `Set :${key} ProLabeller`, plist]);
}
console.log("Development Electron.app renamed to ProLabeller");
