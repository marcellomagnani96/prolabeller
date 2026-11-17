import { describe, expect, it } from "vitest";
import type { FrameInfo, Review } from "../../shared/types";
import {
  bannerLabel, cellKind, progressLabel, clampN, counts, dialogBlocked, exportButtons, isAnchor, matches, nextToReview, parseN, reviewKey, setIntervalEnd, stripCells,
} from "./propagation";

const square = { id: "r", type: "POLYGON" as const, tags: ["FD"], boundingBox: { height: 1, width: 1, left: 0, top: 0 },
  points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] };
const rev = (state: Review["state"], suspicious: string | null = null): Review => ({ run: "r1", from: "f0", state, suspicious });
const frame = (i: number, review: Review | null, regions = [square]): FrameInfo =>
  ({ id: `f${i}`, timestamp: i / 15, state: regions.length ? 2 : 1, regions, review });

describe("cells", () => {
  it("classifies frames", () => {
    expect(cellKind(frame(0, null))).toBe("key");
    expect(cellKind(frame(1, rev("todo")))).toBe("todo");
    expect(cellKind(frame(2, rev("todo", "FD disappeared")))).toBe("sus");
    expect(cellKind(frame(3, rev("accepted")))).toBe("acc");
    expect(cellKind(frame(4, rev("corrected")))).toBe("cor");
    expect(cellKind(frame(5, rev("rejected"), []))).toBe("rej");
    expect(cellKind(frame(6, null, []))).toBeNull();
  });

  it("anchors are user frames with regions, or reviewed propagated ones", () => {
    expect(isAnchor(frame(0, null))).toBe(true);
    expect(isAnchor(frame(0, null, []))).toBe(false);
    expect(isAnchor(frame(0, rev("todo")))).toBe(false);
    expect(isAnchor(frame(0, rev("accepted")))).toBe(true);
  });

  it("strip = propagated frames plus the user frames between them, in time order", () => {
    const m = new Map([0, 1, 2, 3, 9, 20].map((i) => [i, frame(i, i === 0 || i === 3 || i === 20 ? null : rev("todo"))]));
    expect(stripCells(m).map((c) => [c.index, c.kind])).toEqual([[0, "key"], [1, "todo"], [2, "todo"], [3, "key"], [9, "todo"]]);
  });

  it("counts and filters", () => {
    const cells = [{ index: 1, kind: "todo" }, { index: 2, kind: "sus" }, { index: 3, kind: "acc" }] as const;
    expect(counts([...cells])).toEqual({ todo: 1, sus: 1, acc: 1, cor: 0, rej: 0 });
    expect(matches("sus", "todo")).toBe(true);
    expect(matches("acc", "todo")).toBe(false);
    expect(matches("todo", "sus")).toBe(false);
    expect(matches("acc", "all")).toBe(true);
  });

  it("next to review: after the current one, else the first, in the filter", () => {
    const cells = [{ index: 1, kind: "sus" }, { index: 2, kind: "todo" }, { index: 5, kind: "sus" }] as const;
    expect(nextToReview([...cells], 1, "todo")).toBe(2);
    expect(nextToReview([...cells], 2, "sus")).toBe(5);
    expect(nextToReview([...cells], 5, "sus")).toBe(1);
    expect(nextToReview([{ index: 1, kind: "acc" }], 0, "todo")).toBeNull();
  });
});

describe("banner", () => {
  it("names the state", () => {
    expect(bannerLabel(frame(0, null), true)).toBe("Key frame");
    expect(bannerLabel(null, false)).toBe("Unlabelled");
    expect(bannerLabel(frame(1, rev("todo")), true)).toBe("Propagated");
    expect(bannerLabel(frame(1, rev("accepted")), true)).toBe("Propagated · accepted");
    expect(bannerLabel(frame(1, rev("corrected")), true)).toBe("Propagated · corrected");
    expect(bannerLabel(frame(1, rev("rejected"), []), false)).toBe("Propagated · rejected");
  });
});

describe("review keys", () => {
  const ctx = { tool: "select", seedPending: false, selectedId: null as string | null, review: rev("todo") as Review | null };
  it("Enter accepts a propagated frame with any tool, as long as no outline is pending", () => {
    expect(reviewKey("accept", false, ctx)).toBe("accept");
    for (const tool of ["polygon", "lasso", "sam", "grow"]) expect(reviewKey("accept", false, { ...ctx, tool })).toBe("accept");
    expect(reviewKey("accept", false, { ...ctx, review: null })).toBe("none");
    expect(reviewKey("accept", false, { ...ctx, review: rev("rejected") })).toBe("none");
    expect(reviewKey("accept", false, { ...ctx, review: rev("todo", "FD disappeared") })).toBe("accept");
    expect(reviewKey("accept", false, { ...ctx, review: rev("accepted") })).toBe("none");
    expect(reviewKey("accept", false, { ...ctx, review: rev("corrected") })).toBe("none");
    expect(reviewKey("accept", false, { ...ctx, seedPending: true })).toBe("none");
  });
  it("Delete deletes the selected region, otherwise rejects a propagated frame", () => {
    expect(reviewKey("reject", true, { ...ctx, selectedId: "r" })).toBe("delete-region");
    expect(reviewKey("reject", true, ctx)).toBe("reject");
    expect(reviewKey("reject", true, { ...ctx, review: null })).toBe("none");
    expect(reviewKey("reject", true, { ...ctx, review: rev("rejected") })).toBe("none");
    expect(reviewKey("reject", true, { ...ctx, review: rev("corrected") })).toBe("none");
    expect(reviewKey("reject", true, { ...ctx, review: rev("accepted") })).toBe("none");
    expect(reviewKey("reject", true, { ...ctx, review: rev("corrected"), selectedId: "r" })).toBe("delete-region");
    // with another tool a region is never deleted by Delete: the frame is rejected
    expect(reviewKey("reject", true, { ...ctx, tool: "sam" })).toBe("reject");
    expect(reviewKey("reject", true, { ...ctx, tool: "sam", selectedId: "r" })).toBe("reject");
    expect(reviewKey("reject", true, { ...ctx, tool: "grow", seedPending: true })).toBe("none");
  });
  it("keys changed in Settings: another Reject key always rejects; Delete then only deletes regions", () => {
    expect(reviewKey("reject", false, { ...ctx, selectedId: "r" })).toBe("reject");
    expect(reviewKey(null, true, ctx)).toBe("none");
    expect(reviewKey(null, true, { ...ctx, selectedId: "r" })).toBe("delete-region");
    expect(reviewKey(null, false, ctx)).toBe("none");
  });
});

describe("interval and N", () => {
  it("ends must be anchors; ends are kept in time order", () => {
    expect(setIntervalEnd({ start: null, end: null }, "start", 4, false).error).toMatch(/labelled frame/);
    const a = setIntervalEnd({ start: null, end: null }, "start", 10, true).interval;
    expect(setIntervalEnd(a, "end", 2, true).interval).toEqual({ start: 2, end: 10 });
  });
  it("N stays within 1..100", () => {
    expect(clampN(0)).toBe(1);
    expect(clampN(250)).toBe(100);
    expect(clampN(Number.NaN)).toBe(10);
  });
  it("typed N: a number is clamped, anything else keeps the last valid value", () => {
    expect(parseN("5", 10)).toBe(5);
    expect(parseN(" 12 ", 10)).toBe(12);
    expect(parseN("0", 10)).toBe(1);
    expect(parseN("500", 10)).toBe(100);
    expect(parseN("7.6", 10)).toBe(8);
    expect(parseN("", 7)).toBe(7);
    expect(parseN("   ", 7)).toBe(7);
    expect(parseN("abc", 7)).toBe(7);
  });
});

describe("dialogs", () => {
  it("never open over an outline or a seed preview still to confirm", () => {
    expect(dialogBlocked("select", false)).toBeNull();
    expect(dialogBlocked("lasso", false)).toBeNull();
    expect(dialogBlocked("sam", false)).toBeNull();
    expect(dialogBlocked("sam", true)).toMatch(/outline/);
    expect(dialogBlocked("grow", true)).toMatch(/outline/);
    expect(dialogBlocked("polygon", false)).toMatch(/Select/);
  });
});

describe("export dialog", () => {
  it("Enter repeats the choice remembered for the project; Escape is always the safe one", () => {
    expect(exportButtons(true)).toEqual({ confirm: "Save all", cancel: "Save reviewed only", confirmIncludes: true });
    expect(exportButtons(false)).toEqual({ confirm: "Save reviewed only", cancel: "Save all", confirmIncludes: false });
  });
});

describe("progress label", () => {
  it("says it is preparing until the engine knows how many frames there are", () => {
    expect(progressLabel(0, 0)).toMatch(/^Preparing/);
    expect(progressLabel(0, 20)).toBe("Frame 0 of 20");
    expect(progressLabel(7, 20)).toBe("Frame 7 of 20");
  });
});
