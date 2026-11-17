// macOS development only: the app runs inside node_modules' Electron.app, and macOS shows that bundle's name
// ("Electron") in the menu bar and, from the folder name, in the Dock. Turn it into "ProLabeller Dev.app"
// (folder, name and identifier) so the development app is never mistaken for Electron or for the installed
// ProLabeller. Runs after every npm install (postinstall), which may bring Electron.app back; safe to rerun.
// The packaged app takes its name from productName and does not need this.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

if (process.platform !== "darwin") process.exit(0);
const NAME = "ProLabeller Dev";
const dist = fileURLToPath(new URL("../node_modules/electron/dist/", import.meta.url));
const pathTxt = fileURLToPath(new URL("../node_modules/electron/path.txt", import.meta.url));
if (!existsSync(dist)) process.exit(0);

const bundle = `${dist}${NAME}.app`;
if (existsSync(`${dist}Electron.app`)) {
  execFileSync("rm", ["-rf", bundle]);
  renameSync(`${dist}Electron.app`, bundle);
}
if (!existsSync(bundle)) process.exit(0);

const plist = `${bundle}/Contents/Info.plist`;
for (const [key, value] of [["CFBundleName", NAME], ["CFBundleDisplayName", NAME], ["CFBundleIdentifier", "org.prolabeller.dev"]]) {
  execFileSync("/usr/libexec/PlistBuddy", ["-c", `Set :${key} ${value}`, plist]);
}
// the electron package finds its binary through path.txt
const exe = `${NAME}.app/Contents/MacOS/Electron`;
if (readFileSync(pathTxt, "utf8") !== exe) writeFileSync(pathTxt, exe);
// make macOS read the new name now instead of a cached "Electron"
const lsregister = "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
if (existsSync(lsregister)) execFileSync(lsregister, ["-f", bundle]);
console.log(`Development Electron.app renamed to ${NAME}`);
