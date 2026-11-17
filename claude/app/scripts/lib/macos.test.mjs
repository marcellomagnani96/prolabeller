import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkMinMacos, wheelsNeedingNewerMacos } from "./macos.mjs";

function site(wheels) {
  const sp = mkdtempSync(join(tmpdir(), "sp-"));
  for (const [name, tags] of Object.entries(wheels)) {
    const di = join(sp, `${name}.dist-info`);
    mkdirSync(di);
    if (tags) writeFileSync(join(di, "WHEEL"), `Wheel-Version: 1.0\nGenerator: x\nRoot-Is-Purelib: false\n${tags.map((t) => `Tag: ${t}`).join("\n")}\n`);
  }
  return sp;
}

describe("wheelsNeedingNewerMacos", () => {
  it("lists packages whose macosx tag is newer than the minimum, with the version they need", () => {
    const sp = site({
      "torch-2.15.0": ["cp313-cp313-macosx_14_0_arm64"],
      "numpy-2.3.0": ["cp313-cp313-macosx_14_0_arm64"],
      "newer-1.0": ["cp313-cp313-macosx_15_2_arm64"],
      "multi-1.0": ["cp313-cp313-macosx_11_0_arm64", "cp313-cp313-macosx_15_0_arm64"],
    });
    expect(wheelsNeedingNewerMacos(sp, "14.0")).toEqual([{ package: "multi-1.0", needs: "15.0" }, { package: "newer-1.0", needs: "15.2" }]);
    expect(wheelsNeedingNewerMacos(sp, "12.3")).toHaveLength(4);
  });

  it("ignores pure-Python wheels, a missing WHEEL file and non-mac tags", () => {
    const sp = site({ "six-1.17.0": ["py2-none-any", "py3-none-any"], "nowheel-1.0": null, "linux-1.0": ["cp313-cp313-manylinux_2_28_x86_64"] });
    expect(wheelsNeedingNewerMacos(sp, "14.0")).toEqual([]);
  });

  it("compares versions as numbers, not as text (macosx_9_0 is older than 14.0)", () => {
    expect(wheelsNeedingNewerMacos(site({ "a-1": ["cp313-cp313-macosx_9_0_arm64"] }), "14.0")).toEqual([]);
    expect(wheelsNeedingNewerMacos(site({ "a-1": ["cp313-cp313-macosx_14_1_arm64"] }), "14.0")).toEqual([{ package: "a-1", needs: "14.1" }]);
  });
});

describe("checkMinMacos", () => {
  it("passes when every wheel fits", () => {
    expect(() => checkMinMacos(site({ "torch-2.15.0": ["cp313-cp313-macosx_14_0_arm64"] }), "14.0")).not.toThrow();
  });

  it("fails naming the package and the macOS it needs", () => {
    expect(() => checkMinMacos(site({ "torch-2.15.0": ["cp313-cp313-macosx_14_0_arm64"] }), "12.3")).toThrow(/torch-2\.15\.0: macOS 14\.0/);
  });
});
