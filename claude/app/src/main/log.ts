// The app's log for problem reports (Help → Show Log Files): the engine's messages and the app's errors, with date
// and time. Never images or frames. One file; past maxBytes it becomes prolabeller.old.log (two files at most).
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";

export class LogFile {
  readonly path: string;
  private readonly old: string;

  constructor(private readonly dir: string, private readonly maxBytes = 5 * 1024 * 1024) {
    this.path = join(dir, "prolabeller.log");
    this.old = join(dir, "prolabeller.old.log");
  }

  write(text: string): void {
    try {
      mkdirSync(this.dir, { recursive: true });
      const stamp = new Date().toISOString();
      const lines = text.split("\n").filter((l) => l.length > 0).map((l) => `${stamp} ${l}\n`).join("");
      if (!lines) return;
      let size = 0;
      try {
        size = statSync(this.path).size;
      } catch {
        // no log yet
      }
      if (size > 0 && size + lines.length > this.maxBytes) renameSync(this.path, this.old); // replaces the older one
      appendFileSync(this.path, lines);
    } catch {
      // a log that cannot be written must never stop the app
    }
  }
}
