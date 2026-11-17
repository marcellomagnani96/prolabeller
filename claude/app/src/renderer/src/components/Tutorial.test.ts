import { describe, expect, it } from "vitest";
import { fillKeys, placeCard } from "./Tutorial";

const view = { width: 1440, height: 900 };
const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });

describe("tutorial card placement", () => {
  it("goes below a small part when there is room", () => {
    expect(placeCard(rect(600, 40, 300, 40), 340, 180, 6, view)).toEqual({ left: 580, top: 98 });
  });
  it("stays on screen for a part as big as the screen (the frame)", () => {
    const p = placeCard(rect(220, 120, 1000, 640), 340, 180, 6, view);
    expect(p.left).toBeGreaterThanOrEqual(16);
    expect(p.left + 340).toBeLessThanOrEqual(1440 - 16);
    expect(p.top + 180).toBeLessThanOrEqual(900 - 16);
  });
  it("goes beside a tall side panel", () => {
    const p = placeCard(rect(1220, 44, 220, 856), 340, 180, 6, view);
    expect(p.left + 340).toBeLessThanOrEqual(1220);
  });
});

describe("tutorial text", () => {
  it("shows the user's keys, side by side, and nothing for a command without a key", () => {
    const keyOf = (id: string) => ({ prev: "←", next: "→", play: "Space" } as Record<string, string>)[id] ?? "";
    expect(fillKeys("Play{play}, frames{prev}{next}, interval{propagate-interval}.", keyOf)).toBe("Play (Space), frames (← →), interval.");
  });
});
