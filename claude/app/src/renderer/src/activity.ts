/**
 * Active labelling time: the sum of gaps between consecutive user inputs, ignoring gaps
 * longer than `idleMs` (coffee, phone, reading the protocol). Collected per save.
 */
export class ActivityMeter {
  private last: number | null = null;
  private activeMs = 0;
  private vertices = 0;

  constructor(
    private readonly idleMs = 30_000,
    private readonly now: () => number = () => performance.now(),
  ) {}

  input(): void {
    const t = this.now();
    if (this.last !== null) {
      const gap = t - this.last;
      if (gap <= this.idleMs) this.activeMs += gap;
    }
    this.last = t;
  }

  addVertices(n: number): void {
    this.vertices += n;
  }

  /** Stats since the previous take(), then reset. */
  take(): { active_ms: number; vertices: number } {
    const r = { active_ms: Math.round(this.activeMs), vertices: this.vertices };
    this.activeMs = 0;
    this.vertices = 0;
    return r;
  }
}
