import { describe, expect, it } from "vitest";
import type { MasterTag } from "../../shared/types";
import { assignKey, defaultKeymap, resolveHotkeys, type Keymap } from "./keys";

const tag = (acronym: string, key: number | null = null): MasterTag => ({ acronym, name: acronym, category: "X", color: "#000000", key });

describe("keyboard shortcuts for tags", () => {
  it("defaults to the master's key column", () => {
    const d = defaultKeymap([tag("ICA", 3), tag("FD", 1), tag("Su")], ["FD", "ICA", "Su"]);
    expect(d).toEqual({ "1": "FD", "3": "ICA" });
    expect(resolveHotkeys(d, undefined, ["FD", "ICA", "Su"])).toEqual(["FD", "", "ICA", "", "", "", "", "", ""]);
  });

  it("falls back to the first nine project tags without a master", () => {
    const names = Array.from({ length: 12 }, (_, i) => `T${i}`);
    expect(resolveHotkeys(defaultKeymap(null, names), undefined, names)).toEqual(names.slice(0, 9));
  });

  it("a personal keymap replaces the default; tags missing from the project are ignored", () => {
    const d = { "1": "FD" };
    expect(resolveHotkeys(d, { "2": "TD", "3": "gone" }, ["FD", "TD"])).toEqual(["", "TD", "", "", "", "", "", "", ""]);
  });

  it("assigning moves the tag and replaces the previous owner of the key", () => {
    let m: Keymap = { "1": "FD", "2": "TD" };
    m = assignKey(m, "2", "FD");
    expect(m).toEqual({ "2": "FD" });
    m = assignKey(m, "5", "ICA");
    expect(m).toEqual({ "2": "FD", "5": "ICA" });
    expect(assignKey(m, "0", "FD")).toEqual({ "5": "ICA" });
  });
});
