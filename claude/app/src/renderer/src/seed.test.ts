import { describe, expect, it } from "vitest";
import type { SeedStatus } from "../../shared/types";
import {
  AdjustmentCounter, addInput, deleteKeyAction, emptyPrompt, normBox, polygonsToRegions, removeLast, SamWaitMeter,
  samDisabledReason, samParams, samSeedInfo, usableSamSize,
} from "./seed";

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

describe("Grow adjustments (log metric: slider gestures, not slider ticks)", () => {
  it("a drag over many values is one adjustment", () => {
    const c = new AdjustmentCounter();
    c.press();
    for (let i = 0; i < 15; i++) c.change(); // 15 → 30, one onChange per step
    c.release();
    expect(c.count).toBe(1);
  });

  it("a drag that never changed the value, or a bare click on the thumb, counts nothing", () => {
    const c = new AdjustmentCounter();
    c.press();
    c.release();
    expect(c.count).toBe(0);
  });

  it("each keyboard step is its own adjustment (no pointer gesture around it)", () => {
    const c = new AdjustmentCounter();
    c.change();
    c.change();
    c.change();
    expect(c.count).toBe(3);
  });

  it("several gestures add up; a new seed starts again from zero", () => {
    const c = new AdjustmentCounter();
    for (let g = 0; g < 2; g++) {
      c.press();
      c.change();
      c.change();
      c.release();
    }
    expect(c.count).toBe(2);
    c.reset();
    expect(c.count).toBe(0);
    c.change();
    expect(c.count).toBe(1);
  });

  it("a release without a press (pointer left the window) does not count", () => {
    const c = new AdjustmentCounter();
    c.release();
    expect(c.count).toBe(0);
  });
});

describe("SAM wait time (log metric: the user's wait after a prompt change only)", () => {
  const p1 = addInput(emptyPrompt, pt(1, 2));
  const p2 = addInput(p1, pt(3, 4, false));

  it("counts a reply to a new prompt, not the replies caused by Detail moves on the same prompt", () => {
    const m = new SamWaitMeter();
    m.reply(p1, 800); // click
    m.reply(p1, 300); // Detail slider moved
    m.reply(p1, 310); // and again
    expect(m.ms).toBe(800);
    m.reply(p2, 500); // second click: a new prompt
    m.reply(p2, 250); // Detail again
    expect(m.ms).toBe(1300);
  });

  it("Backspace gives a new prompt object, so its reply counts", () => {
    const m = new SamWaitMeter();
    m.reply(p2, 400);
    m.reply(removeLast(p2), 350);
    expect(m.ms).toBe(750);
  });

  it("reset starts a new seed", () => {
    const m = new SamWaitMeter();
    m.reply(p1, 900);
    m.reset();
    expect(m.ms).toBe(0);
    m.reply(p1, 100);
    expect(m.ms).toBe(100);
  });
});

describe("SAM availability", () => {
  const status = (over: Partial<SeedStatus>): SeedStatus => ({
    available: true, sizes: ["large", "base_plus"], size: "auto", device: null, state: "idle", error: null, ...over,
  });

  it("is usable when weights are there and loading did not fail", () => {
    expect(samDisabledReason(null)).toBeNull(); // not known yet: do not block
    expect(samDisabledReason(status({}))).toBeNull();
    expect(samDisabledReason(status({ state: "loading" }))).toBeNull();
    expect(samDisabledReason(status({ state: "ready", device: "mps" }))).toBeNull();
  });

  it("explains missing weights and unreadable weights; a later good status lifts it", () => {
    expect(samDisabledReason(status({ available: false, sizes: [] }))).toMatch(/not installed.*propagation.*Grow still work/);
    const bad = status({ state: "error", error: "checkpoint is corrupt" });
    expect(samDisabledReason(bad)).toContain("checkpoint is corrupt");
    expect(samDisabledReason(status({ state: "ready" }))).toBeNull();
  });

  it("a remembered size that is no longer installed falls back to auto", () => {
    expect(usableSamSize("auto", ["large"])).toBe("auto");
    expect(usableSamSize("large", ["large", "base_plus"])).toBe("large");
    expect(usableSamSize("base_plus", ["large"])).toBe("auto");
    expect(usableSamSize("large", [])).toBe("auto");
  });
});

describe("Delete / Backspace", () => {
  it("removes the selected region only with the Select tool", () => {
    expect(deleteKeyAction("select", false)).toBe("delete-region");
    expect(deleteKeyAction("select", true)).toBe("delete-region");
    expect(deleteKeyAction("polygon", false)).toBe("none");
    expect(deleteKeyAction("lasso", false)).toBe("none");
  });

  it("in SAM/Grow it undoes the last seed input and, with none left, does nothing (never deletes a region)", () => {
    for (const tool of ["sam", "grow"]) {
      expect(deleteKeyAction(tool, true)).toBe("undo-seed-input");
      expect(deleteKeyAction(tool, false)).toBe("none");
    }
  });
});
