import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXTRA, bundledNpm, npmNotices, pythonNotices, renderNotices, writeNotices } from "./notices.mjs";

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

  it("ends with the full LGPL-3.0 text under its own heading", () => {
    const sp = mkdtempSync(join(tmpdir(), "sp-"));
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
