// The installer declares the lowest macOS it runs on (MIN_MACOS). The Python wheels decide the real limit: a wheel tagged
// macosx_14_0_arm64 does not load on macOS 13. The tags are in each *.dist-info/WHEEL, so the build can check them.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const TAG = /^Tag: .*?macosx_(\d+)_(\d+)_/;
const newer = (a, b) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);

/** Packages in site-packages with a wheel tag that needs a newer macOS than `minimum` ("14.0"): [{ package, needs: "15.0" }]. */
export function wheelsNeedingNewerMacos(sitePackages, minimum) {
  const min = minimum.split(".").map(Number);
  const found = [];
  for (const d of readdirSync(sitePackages).filter((n) => n.endsWith(".dist-info")).sort()) {
    const wheel = join(sitePackages, d, "WHEEL");
    if (!existsSync(wheel)) continue;
    const tags = readFileSync(wheel, "utf8").split("\n").map((l) => l.match(TAG)).filter(Boolean).map((m) => [Number(m[1]), Number(m[2])]);
    const worst = tags.reduce((w, t) => (newer(t, w) ? t : w), min);
    if (worst !== min) found.push({ package: d.replace(/\.dist-info$/, ""), needs: worst.join(".") });
  }
  return found;
}

/** Fails the build, naming the packages, when a staged wheel needs a newer macOS than the one the app declares. */
export function checkMinMacos(sitePackages, minimum) {
  const bad = wheelsNeedingNewerMacos(sitePackages, minimum);
  if (bad.length) {
    throw new Error(`minimumSystemVersion is ${minimum}, but these packages need a newer macOS:\n  ${bad.map((b) => `${b.package}: macOS ${b.needs}`).join("\n  ")}\nRaise MIN_MACOS (scripts/lib/paths.mjs, and the macOS version in README.md, release-notes.md, COMMANDS.md) or pin older packages.`);
  }
}
