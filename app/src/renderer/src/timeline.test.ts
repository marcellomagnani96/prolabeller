import { describe, expect, it } from "vitest";
import { frameCount, indexToTime, neighbourTagged, timeToIndex } from "./timeline";

describe("timeline (VoTT 15 fps grid)", () => {
  it("maps indexes to VoTT timestamps (6 decimals)", () => {
    expect([0, 1, 7, 1207].map((i) => indexToTime(i, 15))).toEqual([0, 0.066667, 0.466667, 80.466667]);
  });

  it("maps timestamps back to indexes", () => {
    expect([0, 0.066667, 0.466667, 80.466667, 8].map((t) => timeToIndex(t, 15))).toEqual([0, 1, 7, 1207, 120]);
  });

  it("counts grid frames inside the video like the engine", () => {
    expect(frameCount(4.0, 15)).toBe(60);
    expect(frameCount(221.88, 15)).toBe(3329);
  });

  it("finds previous/next tagged index", () => {
    const tagged = [3, 10, 42];
    expect(neighbourTagged(tagged, 10, +1)).toBe(42);
    expect(neighbourTagged(tagged, 11, -1)).toBe(10);
    expect(neighbourTagged(tagged, 0, -1)).toBeNull();
    expect(neighbourTagged(tagged, 42, +1)).toBeNull();
  });
});
