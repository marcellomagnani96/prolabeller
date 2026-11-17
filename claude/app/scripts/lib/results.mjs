// The project's rule for anything a run produces: human/results/<step>/<YYYY-MM-DD>_<test>/ (see ~/.claude/CLAUDE.md).
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";

export function resultsDir(repoRoot, step, test, date = new Date().toISOString().slice(0, 10)) {
  const dir = join(repoRoot, "human", "results", step, `${date}_${test}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Only the delivered version stays in human/ (older ones remain in GitHub Releases). */
export function keepOnly(repoRoot, step, keep) {
  const base = join(repoRoot, "human", "results", step);
  const gone = readdirSync(base).filter((d) => d !== basename(keep) && !d.startsWith("."));
  for (const d of gone) rmSync(join(base, d), { recursive: true, force: true });
  return gone;
}
