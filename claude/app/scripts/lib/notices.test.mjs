import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EXTRA, SOURCE_OFFER, bundledNpm, npmNotices, pythonNotices, pythonRuntimeNotices, renderNotices, writeNotices } from "./notices.mjs";

/** A staged engine as the build makes it: <engine>/lib/python3.13/site-packages, with Python's LICENSE.txt next to it. */
function stagedEngine(licence = "PSF licence text of the fixture") {
  const lib = join(mkdtempSync(join(tmpdir(), "engine-")), "lib", "python3.13");
  mkdirSync(join(lib, "site-packages"), { recursive: true });
  if (licence !== null) writeFileSync(join(lib, "LICENSE.txt"), licence);
  return join(lib, "site-packages");
}

describe("pythonNotices", () => {
  it("reads name, version, licence and licence files of each installed package", () => {
    const sp = mkdtempSync(join(tmpdir(), "sp-"));
    const di = join(sp, "torch-2.15.0.dist-info");
    mkdirSync(join(di, "licenses"), { recursive: true });
    writeFileSync(join(di, "METADATA"), "Metadata-Version: 2.4\nName: torch\nVersion: 2.15.0\nLicense-Expression: BSD-3-Clause\n\nlong text");
    writeFileSync(join(di, "licenses", "LICENSE"), "BSD licence text");
    const old = join(sp, "av-14.0.0.dist-info");
    mkdirSync(old);
    writeFileSync(join(old, "METADATA"), "Name: av\nVersion: 14.0.0\nLicense: BSD\n");
    writeFileSync(join(old, "LICENSE.txt"), "av licence");
    const e = pythonNotices(sp);
    expect(e.map((x) => x.name)).toEqual(["av", "torch"]);
    expect(e[1]).toMatchObject({ version: "2.15.0", license: "BSD-3-Clause", texts: ["BSD licence text"] });
    expect(e[0].texts).toEqual(["av licence"]);
  });

  it("inside licenses/ it goes into every subfolder and keeps licence-like files only", () => {
    const sp = mkdtempSync(join(tmpdir(), "sp-"));
    const di = join(sp, "torch-2.15.0.dist-info");
    const lic = join(di, "licenses");
    mkdirSync(join(lic, "third_party", "x", "deep"), { recursive: true });
    writeFileSync(join(di, "METADATA"), "Name: torch\nVersion: 2.15.0\nLicense-Expression: BSD-3-Clause\n");
    writeFileSync(join(di, "AUTHORS"), "not a licence outside licenses/");
    writeFileSync(join(lic, "LICENSE"), "top");
    writeFileSync(join(lic, "AUTHORS.py"), "skipped, python");
    writeFileSync(join(lic, "AUTHORS.txt"), "skipped, authors");
    writeFileSync(join(lic, "build_helper.py"), "skipped, python");
    writeFileSync(join(lic, "third_party", "x", "LICENSE"), "nested x");
    writeFileSync(join(lic, "third_party", "x", "deep", "LICENSE.Apache-2.0"), "nested deep");
    writeFileSync(join(lic, "third_party", "x", "notes.md"), "kept, markdown");
    writeFileSync(join(lic, "third_party", "x", "data.json"), "skipped, json");
    expect(pythonNotices(sp)[0].texts).toEqual(["top", "nested x", "nested deep", "kept, markdown"]);
  });
});

describe("npmNotices", () => {
  it("reads package.json licence and LICENSE file", () => {
    const app = mkdtempSync(join(tmpdir(), "app-"));
    const p = join(app, "node_modules", "react");
    mkdirSync(p, { recursive: true });
    writeFileSync(join(p, "package.json"), JSON.stringify({ name: "react", version: "19.3.1", license: "MIT" }));
    writeFileSync(join(p, "LICENSE"), "MIT text");
    expect(npmNotices(app, ["react"])).toEqual([{ name: "react", version: "19.3.1", license: "MIT", texts: ["MIT text"] }]);
  });

  it("does not choke on a folder named like a licence file", () => {
    const app = mkdtempSync(join(tmpdir(), "app-"));
    const p = join(app, "node_modules", "pkg");
    mkdirSync(join(p, "LICENSES"), { recursive: true });
    writeFileSync(join(p, "package.json"), JSON.stringify({ name: "pkg", version: "1.0.0", license: "MIT" }));
    writeFileSync(join(p, "LICENSE"), "pkg text");
    expect(npmNotices(app, ["pkg"])[0].texts).toEqual(["pkg text"]);
  });

  const iconSet = (info, where = "info.json") => {
    const app = mkdtempSync(join(tmpdir(), "app-"));
    const p = join(app, "node_modules", "@iconify-json", "demo");
    mkdirSync(p, { recursive: true });
    writeFileSync(join(p, "package.json"), JSON.stringify({ name: "@iconify-json/demo", version: "1.2.3", license: info.license.spdx }));
    writeFileSync(join(p, where), JSON.stringify(where === "info.json" ? info : { prefix: "demo", info, icons: {} }));
    return npmNotices(app, ["@iconify-json/demo"])[0];
  };
  const author = { name: "Demo Authors", url: "https://example.org/demo" };

  it("builds the text of an icon set without a licence file from info.json: author, licence, MIT text", () => {
    const [t] = iconSet({ author, license: { title: "MIT", spdx: "MIT", url: "https://example.org/demo/LICENSE" } }).texts;
    expect(t).toContain("Author: Demo Authors (https://example.org/demo)");
    expect(t).toContain("Licence: MIT (https://example.org/demo/LICENSE)");
    expect(t).toContain("Copyright (c) Demo Authors");
    expect(t).toContain("Permission is hereby granted, free of charge");
  });

  it("adds the ISC text for ISC sets, and only author and licence lines for Apache-2.0 sets", () => {
    const isc = iconSet({ author, license: { title: "ISC", spdx: "ISC", url: "u" } }).texts[0];
    expect(isc).toContain("Copyright (c) Demo Authors");
    expect(isc).toContain("Permission to use, copy, modify, and/or distribute this software");
    const apache = iconSet({ author, license: { title: "Apache 2.0", spdx: "Apache-2.0", url: "u" } }).texts[0];
    expect(apache).toBe("Author: Demo Authors (https://example.org/demo)\nLicence: Apache 2.0 (u)");
  });

  it("falls back to the info block of icons.json when there is no info.json", () => {
    const [t] = iconSet({ author, license: { title: "MIT", spdx: "MIT", url: "u" } }, "icons.json").texts;
    expect(t).toContain("Author: Demo Authors (https://example.org/demo)");
    expect(t).toContain("Copyright (c) Demo Authors");
  });
});

describe("renderNotices", () => {
  it("one block per package under its section, then the extra text", () => {
    const t = renderNotices([{ title: "Python", entries: [{ name: "torch", version: "2.15.0", license: "BSD-3-Clause", texts: ["T"] }] }], "FFmpeg note");
    expect(t).toContain("== Python ==");
    expect(t).toContain("torch 2.15.0 (BSD-3-Clause)");
    expect(t.indexOf("FFmpeg note")).toBeGreaterThan(t.indexOf("torch"));
  });

  it("puts the written offer of the source code before the first section", () => {
    const t = renderNotices([{ title: "Python", entries: [] }], "x");
    expect(t).toContain(SOURCE_OFFER);
    expect(t.indexOf(SOURCE_OFFER)).toBeLessThan(t.indexOf("== Python =="));
    expect(t).toContain("is available from the authors on request, for at least three years from the date you received this copy");
    expect(t).toContain("FFmpeg as built for PyAV and OpenCV, x264, x265");
  });

  it("prints a section note under its title, and no double space for an entry without version", () => {
    const t = renderNotices([{ title: "Libs", note: "Upstream sources: here", entries: [{ name: "libffi", version: "", license: "MIT", texts: ["T"] }] }], "x");
    expect(t).toContain("== Libs ==\n\nUpstream sources: here\n\n");
    expect(t).toContain("\nlibffi (MIT)\n");
  });
});

describe("pythonRuntimeNotices", () => {
  it("has a CPython entry with the staged LICENSE.txt, then the libraries python-build-standalone builds in", () => {
    const e = pythonRuntimeNotices(stagedEngine());
    expect(e[0]).toMatchObject({ name: "Python", version: "3.13.9" });
    expect(e[0].license).toContain("CPython");
    expect(e[0].license).toContain("python-build-standalone");
    expect(e[0].texts.at(-1)).toBe("PSF licence text of the fixture");
    expect(e[0].texts[0]).toContain("zlib, ncurses and libedit are not part of ProLabeller");
    expect(e.map((x) => x.name)).toEqual(["Python", "OpenSSL", "SQLite", "libffi", "mpdecimal (libmpdec)", "xz / liblzma", "bzip2 / libbzip2", "expat", "Tcl/Tk"]);
  });

  it("includes the full text where the licence asks for the notice, and a statement for the public-domain ones", () => {
    const by = Object.fromEntries(pythonRuntimeNotices(stagedEngine()).map((x) => [x.name, x.texts.join("\n")]));
    expect(by.OpenSSL).toContain("Apache License");
    expect(by.libffi).toContain("Permission is hereby granted, free of charge");
    expect(by.expat).toContain("Permission is hereby granted, free of charge");
    expect(by["mpdecimal (libmpdec)"]).toContain("Redistributions in binary form must reproduce the above copyright");
    expect(by["bzip2 / libbzip2"]).toContain("Julian R Seward");
    expect(by["Tcl/Tk"]).toContain("The authors hereby grant permission to use, copy, modify, distribute");
    expect(by.SQLite).toContain("public domain");
    expect(by["xz / liblzma"]).toContain("public domain");
  });

  it("fails the build when the staged Python has no LICENSE.txt", () => {
    expect(() => pythonRuntimeNotices(stagedEngine(null))).toThrow(/Python licence is missing/);
  });
});

describe("licence texts fetched from the projects", () => {
  it("each file starts with its source", () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), "licences");
    const files = readdirSync(dir).filter((f) => f !== "LGPL-3.0.txt");
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const f of files) expect(readFileSync(join(dir, f), "utf8"), f).toMatch(/^Source: \S+/);
  });
});

describe("bundledNpm", () => {
  it("keeps what ships (react, fonts, icon sets, and react-dom's scheduler) and drops build tools", () => {
    const app = mkdtempSync(join(tmpdir(), "app-"));
    writeFileSync(join(app, "package.json"), JSON.stringify({
      dependencies: { react: "1", "react-dom": "1", "@fontsource-variable/inter": "1" },
      devDependencies: { vite: "1", "@iconify-json/lucide": "1" },
    }));
    for (const n of ["react", "react-dom", "scheduler", "vite", "@fontsource-variable/inter", "@iconify-json/lucide"]) mkdirSync(join(app, "node_modules", n), { recursive: true });
    expect(bundledNpm(app).sort()).toEqual(["@fontsource-variable/inter", "@iconify-json/lucide", "react", "react-dom", "scheduler"]);
  });
});

describe("EXTRA and writeNotices", () => {
  it("names the licence files that ship in Contents/Resources", () => {
    for (const f of ["LICENSE.electron.txt", "LICENSES.chromium.html", "LICENSE.txt"]) expect(EXTRA).toContain(f);
    expect(EXTRA).toContain("Contents/Resources");
  });

  it("says that OpenCV ships its own FFmpeg 7.1.1, GPL version 3 or later, with x264 and x265", () => {
    expect(EXTRA).toContain("OpenCV (opencv-python-headless, Apache-2.0) ships its own, different FFmpeg: version 7.1.1");
    expect(EXTRA).toContain("cv2/.dylibs");
    expect(EXTRA).toContain("--enable-gpl --enable-version3");
    expect(EXTRA).toContain('"GPL version 3 or later"');
    expect(EXTRA).toMatch(/x264 \(core 164\)\s+and x265/);
    expect(EXTRA).toContain("full text of the GNU General Public License\nv3.0 is ProLabeller's own LICENSE.txt");
  });

  it("writes the source offer first, the CPython section, and the packages", () => {
    const sp = stagedEngine();
    const app = mkdtempSync(join(tmpdir(), "app-"));
    writeFileSync(join(app, "package.json"), "{}");
    const out = join(app, "THIRD-PARTY-NOTICES.txt");
    writeNotices(out, sp, app);
    const t = readFileSync(out, "utf8");
    expect(t.indexOf(SOURCE_OFFER)).toBeGreaterThan(-1);
    expect(t.indexOf(SOURCE_OFFER)).toBeLessThan(t.indexOf("== Python runtime"));
    expect(t.indexOf("== Python runtime")).toBeLessThan(t.indexOf("== Python packages (engine) =="));
    expect(t).toContain("Python 3.13.9 (CPython from python-build-standalone; Python Software Foundation License)");
    expect(t).toContain("PSF licence text of the fixture");
    expect(t).toContain("OpenSSL 3.5.4 (Apache-2.0)");
    expect(t).toContain("Tcl/Tk 8.6.14 (Tcl/Tk licence (BSD-style))");
  });

  it("ends with the full LGPL-3.0 text under its own heading", () => {
    const sp = stagedEngine();
    const app = mkdtempSync(join(tmpdir(), "app-"));
    writeFileSync(join(app, "package.json"), "{}");
    const out = join(app, "THIRD-PARTY-NOTICES.txt");
    writeNotices(out, sp, app);
    const t = readFileSync(out, "utf8");
    const at = t.indexOf("== GNU Lesser General Public License v3.0 ==");
    expect(at).toBeGreaterThan(t.indexOf("== Other =="));
    expect(t.slice(at)).toContain("GNU LESSER GENERAL PUBLIC LICENSE");
    expect(t.slice(at)).toContain("Version 3, 29 June 2007");
  });
});
