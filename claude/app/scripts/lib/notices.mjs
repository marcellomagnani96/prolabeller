// THIRD-PARTY-NOTICES.txt for the installed app: the licence of every package that travels with it.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LICENCE_FILE = /^(LICEN[CS]E|COPYING|NOTICE)/i;
const TEXT_FILE = /\.(txt|md|rst)$|^[^.]+$/i; // inside licenses/ folders: text files and files without extension
const LGPL_FILE = join(dirname(fileURLToPath(import.meta.url)), "licences", "LGPL-3.0.txt");

function field(meta, key) {
  const m = meta.match(new RegExp(`^${key}: (.*)$`, "m"));
  return m ? m[1].trim() : "";
}

/** Licence-like files of a dist-info folder: named like a licence, or text files inside its licenses/ folder (any depth). */
function licenceTexts(dir) {
  const out = [];
  const walk = (d, inside) => {
    for (const f of readdirSync(d).sort()) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) {
        if (inside || f === "licenses" || f === "licences") walk(p, true);
      } else if (!/^AUTHORS/i.test(f) && !/\.py$/i.test(f) && (LICENCE_FILE.test(f) || (inside && TEXT_FILE.test(f)))) out.push(readFileSync(p, "utf8").trim());
    }
  };
  walk(dir, false);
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

const MIT_TEXT = (who) => `MIT License

Copyright (c) ${who}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const ISC_TEXT = (who) => `ISC License

Copyright (c) ${who}

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.`;

/** Iconify icon sets (@iconify-json/*) ship no LICENSE file; author and licence are in info.json (or in the info block of icons.json). */
function iconifyText(dir) {
  const read = (f) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), "utf8")) : null);
  const info = read("info.json") ?? read("icons.json")?.info;
  if (!info?.author || !info?.license) return null;
  const { author, license } = info;
  let t = `Author: ${author.name} (${author.url})\nLicence: ${license.title} (${license.url})`;
  if (license.spdx === "MIT") t += `\n\n${MIT_TEXT(author.name)}`;
  else if (license.spdx === "ISC") t += `\n\n${ISC_TEXT(author.name)}`;
  return t;
}

export function npmNotices(appDir, packages) {
  return packages.map((name) => {
    const dir = join(appDir, "node_modules", name);
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const files = readdirSync(dir).filter((f) => LICENCE_FILE.test(f) && statSync(join(dir, f)).isFile()).sort();
    const texts = files.map((f) => readFileSync(join(dir, f), "utf8").trim());
    if (!texts.length) {
      const t = iconifyText(dir);
      if (t) texts.push(t);
    }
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

/**
 * npm packages whose code or files end up inside the app (bundled by vite). The runtime packages are devDependencies
 * (vite bundles them), so this list names what ships: a new runtime package must be added here.
 */
export function bundledNpm(appDir) {
  const pkg = JSON.parse(readFileSync(join(appDir, "package.json"), "utf8"));
  // scheduler is react-dom's own dependency, so it is not in package.json but is bundled with it.
  const all = [...new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {}), "scheduler"])];
  const shipped = (n) => n === "react" || n === "react-dom" || n === "scheduler" || n.startsWith("@fontsource") || n.startsWith("@iconify-json/");
  return all.filter((n) => shipped(n) && existsSync(join(appDir, "node_modules", n)));
}

export const EXTRA = `Electron (MIT): licence text in LICENSE.electron.txt. Chromium: licences in LICENSES.chromium.html.
ProLabeller: GNU General Public License v3.0, full text in LICENSE.txt.
All three files are in ProLabeller.app/Contents/Resources.

FFmpeg 9.0.2, as built for the PyAV wheel by the pyav-ffmpeg project (libavcodec, libavformat, libavutil, libavfilter,
libswscale, libswresample, libavdevice): configured with --enable-version3; the libraries report "LGPL version 3 or
later". The full text of the GNU Lesser General Public License v3.0 is at the end of this file.
Source: https://ffmpeg.org and https://github.com/PyAV-Org/pyav-ffmpeg

These FFmpeg libraries are linked with the codec libraries below. x264 and x265 are licensed under the GNU General
Public License, version 2 or later; the combination is therefore distributed under GPL terms (used here under version
3), which are compatible with ProLabeller's GPL v3.0.
  x264 (GPL-2.0-or-later), https://www.videolan.org/developers/x264.html
  x265 (GPL-2.0-or-later), https://x265.org
  LAME MP3 encoder, bwlame fork (LGPL-2.0-or-later), https://github.com/basswood-io/bwlame
  libvpx (BSD-3-Clause), https://www.webmproject.org
  dav1d (BSD-2-Clause), https://code.videolan.org/videolan/dav1d
  Opus (BSD-3-Clause), https://opus-codec.org
  SVT-AV1 (BSD-3-Clause-Clear and the Alliance for Open Media Patent License 1.0), https://github.com/AOMediaCodec/SVT-AV1
  libwebp and libsharpyuv (BSD-3-Clause), https://chromium.googlesource.com/webm/libwebp
  libvmaf (BSD-2-Clause-Patent), https://github.com/Netflix/vmaf

SAM 2 (Segment Anything Model 2, Meta Platforms): Apache License 2.0; model weights sam2.1_hiera_large.pt and
sam2.1_hiera_base_plus.pt under the same licence. Source: https://github.com/facebookresearch/sam2`;

export function writeNotices(outFile, sitePackages, appDir) {
  const text = renderNotices([
    { title: "Python packages (engine)", entries: pythonNotices(sitePackages) },
    { title: "JavaScript packages, fonts and icons (interface)", entries: npmNotices(appDir, bundledNpm(appDir)) },
  ], EXTRA);
  writeFileSync(outFile, `${text}\n== GNU Lesser General Public License v3.0 ==\n\n${readFileSync(LGPL_FILE, "utf8").trim()}\n`);
}
