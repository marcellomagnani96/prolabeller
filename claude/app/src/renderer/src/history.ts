import type { Region, ReviewState } from "../../shared/types";

/** One change of one frame: undo writes `before` back, redo writes `after`. */
export interface FrameChange {
  kind?: "frame";
  videoId: string;
  t: number;
  before: Region[];
  after: Region[];
  label: string; // e.g. "Draw FD", shown as tooltip of the undo arrow
  /** On a propagated frame: its review state before the edit (the engine marks an edited frame "corrected"). */
  beforeReview?: ReviewState;
}

/**
 * The review state a hand edit starts from; undefined for a frame that was never propagated.
 * When an earlier edit of the frame is still being saved, the engine is about to mark it "corrected".
 */
export function reviewBeforeEdit(review: { state: ReviewState } | null | undefined, savePending: boolean): ReviewState | undefined {
  if (!review) return undefined;
  return savePending ? "corrected" : review.state;
}

/**
 * Replaying a hand edit of a propagated frame writes its regions and its review state together (set_review_state):
 * undo brings back the state it had, redo marks it corrected again. Null for a frame that was never propagated.
 */
export function reviewReplay(c: FrameChange, which: "before" | "after"): { state: ReviewState; regions: Region[] } | null {
  if (!c.beforeReview) return null;
  return { state: which === "before" ? c.beforeReview : "corrected", regions: c[which] };
}

/** A whole propagation: undone by the engine in one step (after a confirmation); never redone. */
export interface PropagationChange {
  kind: "propagation";
  videoId: string;
  runId: string;
  frames: number;
  label: string;
}

/** Accept / reject of a propagated frame. */
export interface ReviewChange {
  kind: "review";
  videoId: string;
  t: number;
  beforeState: ReviewState;
  beforeRegions: Region[];
  afterState: ReviewState;
  label: string;
}

export type Change = FrameChange | PropagationChange | ReviewChange;

export class History {
  private done: Change[] = [];
  private undone: Change[] = [];

  constructor(private readonly limit = 200) {}

  push(change: Change): void {
    this.done.push(change);
    if (this.done.length > this.limit) this.done.shift();
    this.undone = [];
  }

  undo(): Change | null {
    const c = this.done.pop() ?? null;
    if (c && c.kind !== "propagation") this.undone.push(c);
    else if (c) this.undone = []; // earlier undone entries refer to frames whose propagation is gone
    return c;
  }

  redo(): Change | null {
    const c = this.undone.pop() ?? null;
    if (c) this.done.push(c);
    return c;
  }

  clear(): void {
    this.done = [];
    this.undone = [];
  }

  get nextUndo(): Change | null {
    return this.done[this.done.length - 1] ?? null;
  }

  get nextRedo(): Change | null {
    return this.undone[this.undone.length - 1] ?? null;
  }
}
