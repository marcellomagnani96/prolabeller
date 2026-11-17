import { describe, expect, it } from "vitest";
import { accelerator, commandFor, comboOf, display, KEY_COMMANDS, refusal, resolveKeys, setCommandKey } from "./commandKeys";

const press = (key: string, mods: Partial<Record<"shiftKey" | "metaKey" | "ctrlKey" | "altKey", boolean>> = {}) =>
  comboOf({ key, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...mods });

describe("comboOf", () => {
  it("letters are upper-case, with Shift written out", () => {
    expect(press("p")).toBe("P");
    expect(press("P", { shiftKey: true })).toBe("Shift+P");
    expect(press("ArrowRight", { shiftKey: true })).toBe("Shift+ArrowRight");
    expect(press(" ")).toBe("Space");
  });
  it("symbols carry Shift in the character; ⌥ counts only through the character (Italian ⌥è = [)", () => {
    expect(press("?", { shiftKey: true })).toBe("?");
    expect(press("[", { altKey: true })).toBe("[");
    expect(press("ArrowLeft", { altKey: true })).toBeNull();
  });
  it("⌘/Ctrl combinations and lone modifiers are not commands; Backspace is Delete", () => {
    expect(press("z", { metaKey: true })).toBeNull();
    expect(press("Shift", { shiftKey: true })).toBeNull();
    expect(press("Backspace")).toBe("Delete");
  });
});

describe("keys", () => {
  it("defaults are unique", () => {
    const used = KEY_COMMANDS.map((c) => c.key).filter(Boolean);
    expect(new Set(used).size).toBe(used.length);
  });
  it("a changed key replaces the default and finds its command", () => {
    const keys = resolveKeys({ "propagate-forward": "K" });
    expect(commandFor(keys, "K")).toBe("propagate-forward");
    expect(commandFor(keys, "P")).toBeNull();
    expect(commandFor(keys, "Shift+P")).toBe("propagate-back");
  });
  it("taking a key used by another command leaves that one without a key", () => {
    const r = setCommandKey({}, "propagate-forward", "S");
    expect(r.moved).toBe("tool:select");
    const keys = resolveKeys(r.custom);
    expect(keys["propagate-forward"]).toBe("S");
    expect(keys["tool:select"]).toBe("");
  });
  it("going back to the default stores nothing", () => {
    const r = setCommandKey({ "tool:grow": "K" }, "tool:grow", "G");
    expect(r.custom).toEqual({});
  });
  it("label keys, Esc, Tab, and Enter/Delete outside Accept/Reject are refused", () => {
    expect(refusal("tool:grow", "3")).toMatch(/label keys/);
    expect(refusal("tool:grow", "Escape")).not.toBeNull();
    expect(refusal("tool:grow", "Enter")).not.toBeNull();
    expect(refusal("accept", "Enter")).toBeNull();
    expect(refusal("accept", "Shift+Enter")).not.toBeNull();
    expect(refusal("reject", "Delete")).toBeNull();
    expect(refusal("tool:grow", "K")).toBeNull();
  });
});

describe("shown", () => {
  it("on buttons and in the menu", () => {
    expect(display("Shift+P")).toBe("⇧P");
    expect(display("ArrowLeft")).toBe("←");
    expect(display("")).toBe("");
    expect(accelerator("Shift+ArrowRight")).toBe("Shift+Right");
    expect(accelerator("[")).toBe("[");
    expect(accelerator("È")).toBeUndefined();
  });
});
