import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bundledNpm, npmNotices, pythonNotices, renderNotices } from "./notices.mjs";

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
