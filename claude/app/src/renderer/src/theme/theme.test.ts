import { describe, expect, it } from "vitest";
import { clock, secondStep } from "../components/Timeline";
import { contrast, DEFAULT_THEME, onColor, PALETTES, readabilityWarnings, stepTextSize, textSizeOf } from "./theme";

describe("text size", () => {
  it("steps between Small, Medium and Large and stops at the ends", () => {
    expect(textSizeOf(DEFAULT_THEME)).toBe("M");
    const l = stepTextSize(DEFAULT_THEME, 1);
    expect(textSizeOf(l)).toBe("L");
    expect(textSizeOf(stepTextSize(l, 1))).toBe("L");
    expect(textSizeOf(stepTextSize(stepTextSize(DEFAULT_THEME, -1), -1))).toBe("S");
  });
});

describe("colours", () => {
  it("measures contrast like WCAG", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrast("#777777", "#777777")).toBe(1);
  });
  it("puts dark text on light accents and white on dark ones", () => {
    expect(onColor("#ffd60a")).toBe("#111111");
    expect(onColor("#1f2937")).toBe("#ffffff");
  });
  it("ships presets whose text is readable", () => {
    for (const p of PALETTES) expect(readabilityWarnings(p.colors), p.id).toEqual([]);
  });
});

describe("video bar", () => {
  it("writes times as m:ss and m:ss.cc", () => {
    expect(clock(8.266667, true)).toBe("0:08.27");
    expect(clock(221)).toBe("3:41");
  });
  it("labels at most ~12 seconds marks", () => {
    expect(secondStep(221)).toBe(30);
    expect(secondStep(8)).toBe(1);
  });
});
