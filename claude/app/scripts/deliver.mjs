// After the checks (plan Task 6): copy the dmg to human/results/package/<date>_<version>/ with its release notes,
// removing the previously delivered version from human/. Publishing on GitHub is a separate step, only with the
// user's OK: the command to run is printed at the end.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { APP_DIR, BUILDS, REPO_ROOT } from "./lib/paths.mjs";
import { keepOnly, resultsDir } from "./lib/results.mjs";

const { version } = JSON.parse(readFileSync(join(APP_DIR, "package.json"), "utf8"));
const dmg = `ProLabeller-${version}.dmg`;
const source = join(BUILDS, version, dmg);
if (!existsSync(source)) {
  console.error(`${source} not found: run "npm run dist" first.`);
  process.exit(1);
}
const dir = resultsDir(REPO_ROOT, "package", version);
copyFileSync(source, join(dir, dmg));
const notes = readFileSync(join(APP_DIR, "scripts", "release-notes.md"), "utf8").replaceAll("{version}", version);
writeFileSync(join(dir, "release-notes.md"), notes);
const removed = keepOnly(REPO_ROOT, "package", dir);
console.log(`Delivered in ${dir}${removed.length ? `\nRemoved from human/: ${removed.join(", ")}` : ""}`);
console.log(`\nTo archive it on GitHub (private repo), only with the user's OK:\n  gh release create v${version} "${join(dir, dmg)}" --title "ProLabeller ${version}" --notes-file "${join(dir, "release-notes.md")}"`);
