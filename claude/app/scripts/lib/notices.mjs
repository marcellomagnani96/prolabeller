// THIRD-PARTY-NOTICES.txt for the installed app: the licence of every package that travels with it.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const LICENCE_FILE = /^(LICEN[CS]E|COPYING|NOTICE)/i;

function field(meta, key) {
  const m = meta.match(new RegExp(`^${key}: (.*)$`, "m"));
  return m ? m[1].trim() : "";
}

function licenceTexts(dir) {
  const out = [];
  const walk = (d) => {
    for (const f of readdirSync(d).sort()) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) {
        if (f === "licenses" || f === "licences") walk(p);
      } else if (LICENCE_FILE.test(f) || d.endsWith("licenses") || d.endsWith("licences")) out.push(readFileSync(p, "utf8").trim());
    }
  };
  walk(dir);
  return out;
}

export function pythonNotices(sitePackages) {
  return readdirSync(sitePackages)
    .filter((d) => d.endsWith(".dist-info"))
    .map((d) => {
      const dir = join(sitePackages, d);
      const meta = readFileSync(join(dir, "METADATA"), "utf8").split("\n\n")[0];
      return { name: field(meta, "Name"), version: field(meta, "Version"), license: field(meta, "License-Expression") || field(meta, "License") || "see text", texts: licenceTexts(dir) };
    })
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

export function npmNotices(appDir, packages) {
  return packages.map((name) => {
    const dir = join(appDir, "node_modules", name);
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const texts = readdirSync(dir).filter((f) => LICENCE_FILE.test(f)).sort().map((f) => readFileSync(join(dir, f), "utf8").trim());
    return { name, version: pkg.version, license: typeof pkg.license === "string" ? pkg.license : "see text", texts };
  });
}

export function renderNotices(sections, extra) {
  const rule = "-".repeat(78);
  let t = "ProLabeller includes the following third-party software.\nProLabeller itself: GNU General Public License v3.0.\n\n";
  for (const s of sections) {
    t += `== ${s.title} ==\n\n`;
    for (const e of s.entries) t += `${rule}\n${e.name} ${e.version} (${e.license})\n${rule}\n${e.texts.join("\n\n") || "(no licence file shipped; licence as stated above)"}\n\n`;
  }
  return t + `== Other ==\n\n${extra}\n`;
}

/** npm packages whose code or files end up inside the app (bundled by vite). */
export function bundledNpm(appDir) {
  const pkg = JSON.parse(readFileSync(join(appDir, "package.json"), "utf8"));
  // scheduler is react-dom's own dependency, so it is not in package.json but is bundled with it.
  const all = [...new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {}), "scheduler"])];
  const shipped = (n) => n === "react" || n === "react-dom" || n === "scheduler" || n.startsWith("@fontsource") || n.startsWith("@iconify-json/");
  return all.filter((n) => shipped(n) && existsSync(join(appDir, "node_modules", n)));
}

export const EXTRA = `Electron (MIT) and Chromium: the Chromium licences are in LICENSES.chromium.html inside the app
(ProLabeller.app/Contents/Resources).

FFmpeg: PyAV ships FFmpeg libraries, licensed under the GNU Lesser General Public License v2.1 or later.
Source: https://ffmpeg.org/download.html

SAM 2 (Segment Anything Model 2, Meta Platforms): Apache License 2.0; model weights sam2.1_hiera_large.pt and
sam2.1_hiera_base_plus.pt under the same licence. Source: https://github.com/facebookresearch/sam2`;

export function writeNotices(outFile, sitePackages, appDir) {
  writeFileSync(outFile, renderNotices([
    { title: "Python packages (engine)", entries: pythonNotices(sitePackages) },
    { title: "JavaScript packages, fonts and icons (interface)", entries: npmNotices(appDir, bundledNpm(appDir)) },
  ], EXTRA));
}
