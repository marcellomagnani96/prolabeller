// Pure helpers for propagation and review (no React, no engine): easy to test.
import type { FrameInfo, Review } from "../../shared/types";

export type CellKind = "key" | "todo" | "sus" | "acc" | "cor" | "rej";
export type Filter = "all" | "todo" | "sus";
export interface Cell {
  index: number;
  kind: CellKind;
}

export const N_DEFAULT = 10;
export const LONG_STRETCH = 30; // frames: above this, ask before propagating an interval

export function clampN(n: number): number {
  if (!Number.isFinite(n)) return N_DEFAULT;
  return Math.max(1, Math.min(100, Math.round(n)));
}

/** What the text typed in the N field means: the clamped number, or `last` when it is empty or not a number. */
export function parseN(text: string, last: number): number {
  if (text.trim() === "") return last;
  const n = Number(text);
  return Number.isFinite(n) ? clampN(n) : last;
}

/** A user frame: regions, and either not propagated or propagated and then accepted/corrected. */
export function isAnchor(f: FrameInfo | null | undefined): boolean {
  if (!f || f.regions.length === 0) return false;
  return !f.review || f.review.state === "accepted" || f.review.state === "corrected";
}

export function cellKind(f: FrameInfo): CellKind | null {
  const r = f.review;
  if (!r) return f.regions.length ? "key" : null;
  if (r.state === "todo") return r.suspicious ? "sus" : "todo";
  return ({ accepted: "acc", corrected: "cor", rejected: "rej" } as const)[r.state];
}

/** Propagated frames, plus the user frames that sit between the first and the last of them. */
export function stripCells(framesByIndex: Map<number, FrameInfo>): Cell[] {
  const propagated = [...framesByIndex.entries()].filter(([, f]) => f.review).map(([i]) => i);
  if (propagated.length === 0) return [];
  const lo = Math.min(...propagated);
  const hi = Math.max(...propagated);
  const cells: Cell[] = [];
  for (const [i, f] of framesByIndex) {
    const kind = cellKind(f);
    if (!kind) continue;
    if (f.review || (kind === "key" && i >= lo - 1 && i <= hi + 1)) cells.push({ index: i, kind });
  }
  return cells.sort((a, b) => a.index - b.index);
}

export function counts(cells: Cell[]): Record<Exclude<CellKind, "key">, number> {
  const c = { todo: 0, sus: 0, acc: 0, cor: 0, rej: 0 };
  for (const cell of cells) if (cell.kind !== "key") c[cell.kind]++;
  return c;
}

export function matches(kind: CellKind, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "sus") return kind === "sus";
  return kind === "todo" || kind === "sus";
}

/** The next frame to review in the filter: after `from`, else from the start; null when none is left. */
export function nextToReview(cells: Cell[], from: number, filter: Filter): number | null {
  const open = cells.filter((c) => (c.kind === "todo" || c.kind === "sus") && matches(c.kind, filter));
  return (open.find((c) => c.index > from) ?? open[0])?.index ?? null;
}

export function bannerLabel(f: FrameInfo | null, hasRegions: boolean): string {
  const r = f?.review;
  if (!r) return hasRegions ? "Key frame" : "Unlabelled";
  return { todo: "Propagated", accepted: "Propagated · accepted", corrected: "Propagated · corrected",
    rejected: "Propagated · rejected" }[r.state];
}

export type ReviewKeyAction = "accept" | "reject" | "delete-region" | "none";

/**
 * The Accept / Reject keys (Enter and Delete unless changed in Settings) while reviewing, with any tool (the user
 * often arrives with the tool used to label). `cmd` is the command of the key pressed, `isDelete` whether it was the
 * Delete/Backspace key. A pending SAM/Grow outline keeps the keys (commit, take back an input); a polygon being drawn
 * captures them in the canvas before the editor sees them. Delete on a selected region (Select tool) deletes the
 * region, as in M1/M2.
 */
export function reviewKey(
  cmd: string | null,
  isDelete: boolean,
  ctx: { tool: string; seedPending: boolean; selectedId: string | null; review: Review | null | undefined },
): ReviewKeyAction {
  if (ctx.seedPending) return "none";
  if (isDelete && ctx.tool === "select" && ctx.selectedId) return "delete-region";
  const open = ctx.review?.state === "todo"; // still to review (or suspicious)
  if (cmd === "accept") return open ? "accept" : "none";
  if (cmd === "reject") return open ? "reject" : "none";
  return "none";
}

export interface Interval {
  start: number | null;
  end: number | null;
}

export function setIntervalEnd(iv: Interval, which: "start" | "end", index: number, anchor: boolean):
  { interval: Interval; error?: string } {
  if (!anchor) return { interval: iv, error: `The interval must ${which} on one of your labelled frames.` };
  const next = { ...iv, [which]: index };
  if (next.start !== null && next.end !== null && next.start > next.end) return { interval: { start: next.end, end: next.start } };
  return { interval: next };
}

/**
 * Why a propagation dialog (or the undo confirmation) must not open now; null = it may.
 * The canvas captures Enter/Esc/Backspace while a polygon outline is being drawn, and it does not tell the editor
 * whether one is: with the Polygon tool the dialog is refused rather than throwing the outline away.
 */
export function dialogBlocked(tool: string, seedPending: boolean): string | null {
  if (seedPending) return "Finish or cancel the current outline first.";
  if (tool === "polygon") return "Finish or cancel the current outline first, then switch to Select.";
  return null;
}

/** Export with frames still to review: Enter (the confirm button) repeats the project's remembered choice. */
export function exportButtons(remembered: boolean): { confirm: string; cancel: string; confirmIncludes: boolean } {
  const all = "Save all", reviewed = "Save reviewed only";
  return remembered ? { confirm: all, cancel: reviewed, confirmIncludes: true } : { confirm: reviewed, cancel: all, confirmIncludes: false };
}

/** The progress line: before the engine knows the frame count it is loading SAM (first time) and reading frames. */
export function progressLabel(done: number, total: number): string {
  return total === 0 ? "Preparing… (the first time, SAM takes a few seconds to load)" : `Frame ${done} of ${total}`;
}
