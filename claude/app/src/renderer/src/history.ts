import type { Region } from "../../shared/types";

/** One change of one frame: undo writes `before` back, redo writes `after`. */
export interface Change {
  videoId: string;
  t: number;
  before: Region[];
  after: Region[];
  label: string; // e.g. "Draw FD", shown as tooltip of the undo arrow
}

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
    if (c) this.undone.push(c);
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
