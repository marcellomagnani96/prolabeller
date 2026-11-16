import { describe, expect, it } from "vitest";
import type { FrameInfo, ProjectSummary } from "../../shared/types";
import { ActivityMeter } from "./activity";
import { area, nearestVertex, pointInPolygon, regionAt, simplify, simplifyClosed } from "./geometry";
import { History, reviewBeforeEdit, reviewReplay } from "./history";
import { copyRegions, lastLabelledBefore, makeRegion, newRegionId, withFrame, withPoints } from "./regions";

const SQ = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 0, y: 100 },
];

describe("geometry", () => {
  it("simplifies a straight noisy line to its ends", () => {
    const line = Array.from({ length: 50 }, (_, i) => ({ x: i, y: i % 2 ? 0.3 : -0.3 }));
    expect(simplify(line, 1)).toEqual([line[0], line[49]]);
  });

  it("keeps the corners of a closed freehand square", () => {
    const outline = [];
    for (let i = 0; i < 100; i++) outline.push({ x: i, y: 0 });
    for (let i = 0; i < 100; i++) outline.push({ x: 100, y: i });
    for (let i = 100; i > 0; i--) outline.push({ x: i, y: 100 });
    for (let i = 100; i > 0; i--) outline.push({ x: 0, y: i });
    const s = simplifyClosed(outline, 1);
    expect(s.length).toBeGreaterThanOrEqual(4);
    expect(s.length).toBeLessThanOrEqual(6);
    expect(area(s)).toBeCloseTo(10000, -2);
  });

  it("hit-tests polygons and prefers the smallest overlapping one", () => {
    expect(pointInPolygon({ x: 50, y: 50 }, SQ)).toBe(true);
    expect(pointInPolygon({ x: 150, y: 50 }, SQ)).toBe(false);
    const big = makeRegion("FD", SQ, "big");
    const small = makeRegion("ICA", [{ x: 40, y: 40 }, { x: 60, y: 40 }, { x: 60, y: 60 }], "small");
    expect(regionAt({ x: 55, y: 45 }, [small, big])?.id).toBe("small");
    expect(regionAt({ x: 10, y: 80 }, [small, big])?.id).toBe("big");
    expect(regionAt({ x: 500, y: 500 }, [small, big])).toBeNull();
  });

  it("finds the nearest vertex within a radius", () => {
    expect(nearestVertex({ x: 98, y: 3 }, SQ, 5)).toBe(1);
    expect(nearestVertex({ x: 50, y: 50 }, SQ, 5)).toBeNull();
  });
});

describe("regions", () => {
  it("makes VoTT-shaped regions with exact bounding boxes", () => {
    const r = makeRegion("FD", [{ x: 10.5, y: 20 }, { x: 110, y: 20 }, { x: 110, y: 70.25 }]);
    expect(Object.keys(r)).toEqual(["id", "type", "tags", "boundingBox", "points"]);
    expect(r.boundingBox).toEqual({ height: 50.25, width: 99.5, left: 10.5, top: 20 });
    expect(r.id).toHaveLength(10);
    expect(() => makeRegion("FD", SQ.slice(0, 2))).toThrow();
    expect(withPoints(r, SQ).boundingBox).toEqual({ height: 100, width: 100, left: 0, top: 0 });
  });

  it("generates distinct shortid-like ids", () => {
    const ids = new Set(Array.from({ length: 500 }, () => newRegionId()));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{10}$/);
  });

  const frames: FrameInfo[] = [
    { id: "a", timestamp: 1, state: 2, regions: [makeRegion("FD", SQ, "r1"), makeRegion("TD", SQ, "r2")] },
    { id: "b", timestamp: 2, state: 1, regions: [] },
    { id: "c", timestamp: 5, state: 2, regions: [makeRegion("FD", SQ, "r3")] },
  ];

  it("finds the last labelled frame before t (visited frames are skipped)", () => {
    expect(lastLabelledBefore(frames, 4)?.id).toBe("a");
    expect(lastLabelledBefore(frames, 5)?.id).toBe("a");
    expect(lastLabelledBefore(frames, 9)?.id).toBe("c");
    expect(lastLabelledBefore(frames, 1)).toBeNull();
  });

  it("skips propagated frames not reviewed yet or rejected; accepted and corrected count as labelled", () => {
    const rev = (state: "todo" | "accepted" | "corrected" | "rejected") => ({ state, suspicious: null, run: "x" }) as never;
    const withProp = (state: "todo" | "accepted" | "corrected" | "rejected"): FrameInfo[] =>
      [...frames, { id: "p", timestamp: 7, state: 2, regions: [makeRegion("FD", SQ, "r4")], review: rev(state) }];
    expect(lastLabelledBefore(withProp("todo"), 9)?.id).toBe("c");
    expect(lastLabelledBefore(withProp("rejected"), 9)?.id).toBe("c");
    expect(lastLabelledBefore(withProp("accepted"), 9)?.id).toBe("p");
    expect(lastLabelledBefore(withProp("corrected"), 9)?.id).toBe("p");
  });

  it("copies regions with new ids and remembers the source", () => {
    const { regions, copiedFrom } = copyRegions(frames[0].regions);
    expect(regions.map((r) => r.tags[0])).toEqual(["FD", "TD"]);
    expect(regions.every((r) => r.id !== "r1" && r.id !== "r2")).toBe(true);
    expect(Object.values(copiedFrom)).toEqual(["r1", "r2"]);
    regions[0].points[0].x = 999;
    expect(frames[0].regions[0].points[0].x).toBe(0); // deep copy
    expect(copyRegions(frames[0].regions, "TD").regions.map((r) => r.tags[0])).toEqual(["TD"]);
  });

  it("replaces or inserts a frame keeping time order", () => {
    const s = { frames: { v: frames } } as unknown as ProjectSummary;
    const added = withFrame(s, "v", { id: "x", timestamp: 3, state: 2, regions: [] });
    expect(added.frames.v.map((f) => f.id)).toEqual(["a", "b", "x", "c"]);
    const replaced = withFrame(added, "v", { id: "b", timestamp: 2, state: 2, regions: [] });
    expect(replaced.frames.v.find((f) => f.id === "b")?.state).toBe(2);
    expect(s.frames.v).toBe(frames); // input untouched
  });
});

describe("history", () => {
  it("undoes and redoes in order; a new change clears redo", () => {
    const h = new History();
    const c = (label: string) => ({ videoId: "v", t: 0, before: [], after: [], label });
    h.push(c("1"));
    h.push(c("2"));
    expect(h.undo()?.label).toBe("2");
    expect(h.nextRedo?.label).toBe("2");
    expect(h.redo()?.label).toBe("2");
    h.undo();
    h.push(c("3"));
    expect(h.nextRedo).toBeNull();
    expect(h.undo()?.label).toBe("3");
    expect(h.undo()?.label).toBe("1");
    expect(h.undo()).toBeNull();
  });
});

describe("activity", () => {
  it("sums short gaps and ignores idle ones", () => {
    let now = 0;
    const m = new ActivityMeter(30_000, () => now);
    m.input();
    now = 2_000;
    m.input();
    now = 5_000;
    m.input();
    now = 600_000; // 10 minutes away
    m.input();
    now = 601_000;
    m.input();
    m.addVertices(7);
    expect(m.take()).toEqual({ active_ms: 6_000, vertices: 7 });
    expect(m.take()).toEqual({ active_ms: 0, vertices: 0 });
  });
});

describe("history with propagations", () => {
  it("undoing a propagation offers no redo", () => {
    const h = new History();
    h.push({ kind: "propagation", videoId: "v", runId: "r1", frames: 5, label: "Propagate 5 frames" });
    expect(h.undo()?.kind).toBe("propagation");
    expect(h.nextRedo).toBeNull();
  });

  it("undoing a propagation also clears what was undone before it", () => {
    const h = new History();
    h.push({ videoId: "v", t: 0, before: [], after: [], label: "A" });
    h.push({ kind: "propagation", videoId: "v", runId: "r1", frames: 5, label: "P" });
    h.push({ kind: "review", videoId: "v", t: 1, beforeState: "todo", beforeRegions: [], afterState: "accepted", label: "B" });
    expect(h.undo()?.label).toBe("B");
    expect(h.undo()?.kind).toBe("propagation");
    expect(h.nextRedo).toBeNull();
  });
});

describe("history of hand edits on propagated frames", () => {
  const r = (id: string) => makeRegion("FD", SQ, id);

  it("remembers the review state the edit started from", () => {
    expect(reviewBeforeEdit(null, false)).toBeUndefined(); // never propagated
    expect(reviewBeforeEdit({ state: "todo" }, false)).toBe("todo");
    expect(reviewBeforeEdit({ state: "accepted" }, false)).toBe("accepted");
    // an earlier edit of this frame is still being saved: the engine is about to mark it corrected
    expect(reviewBeforeEdit({ state: "todo" }, true)).toBe("corrected");
  });

  it("undo writes the regions back with the state they had; redo marks the frame corrected again", () => {
    const c = { videoId: "v", t: 0.2, before: [r("m")], after: [r("u")], label: "Draw FD", beforeReview: "todo" as const };
    expect(reviewReplay(c, "before")).toEqual({ state: "todo", regions: [r("m")] });
    expect(reviewReplay(c, "after")).toEqual({ state: "corrected", regions: [r("u")] });
    expect(reviewReplay({ ...c, beforeReview: undefined }, "before")).toBeNull(); // a plain save
  });
});
