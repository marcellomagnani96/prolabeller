import { describe, expect, it } from "vitest";
import { addInput, emptyPrompt, normBox, polygonsToRegions, removeLast, samParams, samSeedInfo } from "./seed";

const pt = (x: number, y: number, positive = true) => ({ kind: "point" as const, p: { x, y }, positive });

describe("SAM prompt", () => {
  it("collects points and one box; a new box replaces the old one", () => {
    let pr = addInput(emptyPrompt, pt(1, 2));
    pr = addInput(pr, { kind: "box", box: { x0: 0, y0: 0, x1: 10, y1: 10 } });
    pr = addInput(pr, pt(3, 4, false));
    pr = addInput(pr, { kind: "box", box: { x0: 5, y0: 5, x1: 20, y1: 20 } });
    expect(samParams(pr)).toEqual({ points: [[1, 2], [3, 4]], labels: [1, 0], box: [5, 5, 20, 20] });
  });

  it("Backspace removes the last input, whatever it was", () => {
    let pr = addInput(addInput(emptyPrompt, pt(1, 2)), { kind: "box", box: { x0: 0, y0: 0, x1: 9, y1: 9 } });
    pr = removeLast(pr);
    expect(samParams(pr)).toEqual({ points: [[1, 2]], labels: [1], box: null });
    expect(removeLast(removeLast(pr)).inputs).toEqual([]);
  });

  it("seed info for the log", () => {
    let pr = addInput(addInput(emptyPrompt, pt(1, 2)), pt(3, 4, false));
    pr = addInput(pr, pt(5, 6));
    expect(samSeedInfo(pr, 1234.6, "large", "mps")).toEqual({
      positive: 2, negative: 1, box: false, wait_ms: 1235, model: "large", device: "mps",
    });
  });
});

describe("helpers", () => {
  it("normBox orders corners", () => {
    expect(normBox({ x: 10, y: 2 }, { x: 3, y: 8 })).toEqual({ x0: 3, y0: 2, x1: 10, y1: 8 });
  });

  it("polygons become tagged VoTT regions, degenerate ones skipped", () => {
    const tri = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }];
    const regs = polygonsToRegions([tri, tri.slice(0, 2)], "ICA");
    expect(regs).toHaveLength(1);
    expect(regs[0]).toMatchObject({ type: "POLYGON", tags: ["ICA"], boundingBox: { left: 0, top: 0, width: 4, height: 3 } });
    expect(regs[0].id).toHaveLength(10);
  });
});
