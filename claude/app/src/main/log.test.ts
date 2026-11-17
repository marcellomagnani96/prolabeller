import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LogFile } from "./log";

const dir = () => mkdtempSync(join(tmpdir(), "pl-log-"));

describe("LogFile", () => {
  it("writes each line with date and time, creating the folder", () => {
    const d = join(dir(), "Logs", "ProLabeller");
    const log = new LogFile(d);
    log.write("[engine] INFO ready\nsecond line\n");
    const text = readFileSync(join(d, "prolabeller.log"), "utf8");
    expect(text).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z \[engine\] INFO ready\n/);
    expect(text.trim().split("\n")).toHaveLength(2);
  });
  it("past the limit the log becomes prolabeller.old.log; only two files are kept", () => {
    const d = dir();
    const log = new LogFile(d, 100);
    writeFileSync(join(d, "prolabeller.old.log"), "oldest");
    log.write("x".repeat(90));
    log.write("y".repeat(30));
    expect(readFileSync(join(d, "prolabeller.old.log"), "utf8")).toContain("x".repeat(90));
    expect(readFileSync(join(d, "prolabeller.log"), "utf8")).toContain("y".repeat(30));
    expect(existsSync(join(d, "prolabeller.old.old.log"))).toBe(false);
  });
  it("never throws, even if the folder cannot be written", () => {
    const log = new LogFile("/dev/null/not-a-folder");
    expect(() => log.write("hello")).not.toThrow();
  });
});
