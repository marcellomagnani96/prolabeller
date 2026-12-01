import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { keepOnly, resultsDir } from "./results.mjs";

describe("results folder rule", () => {
  it("human/results/<step>/<date>_<test>/", () => {
    const root = mkdtempSync(join(tmpdir(), "repo-"));
    const d = resultsDir(root, "package", "1.0.0", "2026-11-17");
    expect(d).toBe(join(root, "human", "results", "package", "2026-11-17_1.0.0"));
    expect(existsSync(d)).toBe(true);
  });
  it("keepOnly removes the other versions of the step", () => {
    const root = mkdtempSync(join(tmpdir(), "repo-"));
    const old = resultsDir(root, "package", "0.9.0", "2026-11-01");
    const cur = resultsDir(root, "package", "1.0.0", "2026-11-17");
    mkdirSync(join(old, "data"));
    expect(keepOnly(root, "package", cur)).toEqual(["2026-11-01_0.9.0"]);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(cur)).toBe(true);
  });
});
