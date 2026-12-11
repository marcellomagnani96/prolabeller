import { describe, expect, it } from "vitest";
import { approachChoices, masterFor, storedMasters } from "../../shared/masters";
import type { Master } from "../../shared/types";

const tag = (acronym: string) => ({ acronym, name: acronym, category: "C", color: "#5db300", key: null });
const m = (name: string, version: string, approaches: string[]): Master => ({
  name, source: `${name}.xlsx`, version, approaches: Object.fromEntries(approaches.map((a) => [a, [tag("A")]])),
});
const at = (master: Master) => ({ master, addedAt: null, origin: "imported" });

describe("label lists", () => {
  it("keeps one entry per list, newest first", () => {
    const s = { master: null, masters: [at(m("rs", "v2", ["retrosigmoid"])), at(m("pt", "a", ["pterional"])), at(m("rs", "v1", ["retrosigmoid"]))] };
    expect(storedMasters(s).map((x) => `${x.master.name}:${x.master.version}`)).toEqual(["rs:v2", "pt:a"]);
  });

  it("old settings: the version that was in use wins", () => {
    const s = { master: m("pt", "old", ["pterional"]), masters: [at(m("pt", "new", ["pterional"])), at(m("pt", "old", ["pterional"]))] };
    expect(storedMasters(s).map((x) => x.master.version)).toEqual(["old"]);
  });

  it("a project uses the list it was created with", () => {
    const lists = [m("other", "x", ["pterional"]), m("pt", "b", ["pterional"])];
    expect(masterFor(lists, { approach: "pterional", master: { name: "pt" } })?.name).toBe("pt");
    expect(masterFor(lists, { approach: "pterional", master: { name: "gone" } })?.name).toBe("other");
    expect(masterFor(lists, { approach: "retrosigmoid", master: null })).toBeNull();
    expect(masterFor(lists, { approach: null, master: null })).toBeNull();
  });

  it("offers every approach of every list", () => {
    const c = approachChoices([m("pt", "a", ["pterional"]), m("rs", "b", ["retrosigmoid", "far lateral"])]);
    expect(c.map((x) => x.approach)).toEqual(["pterional", "retrosigmoid", "far lateral"]);
    expect(new Set(c.map((x) => x.key)).size).toBe(3);
  });
});
