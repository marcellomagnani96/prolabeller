// Talks to the Python engine: one JSON object per line on its stdin/stdout.
// Transport-agnostic (a write function + feed()), so it is unit-testable without a process.

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

export class EngineClient {
  private nextId = 1;
  private buffer = "";
  private pending = new Map<number, Pending>();
  private dead: Error | null = null;

  constructor(private readonly write: (line: string) => void) {}

  call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (this.dead) return Promise.reject(this.dead);
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.write(JSON.stringify({ id, method, params }) + "\n");
    });
  }

  /** Feed raw stdout data from the engine. */
  feed(chunk: string): void {
    this.buffer += chunk;
    let newline: number;
    while ((newline = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (line) this.handleLine(line);
    }
  }

  /** The engine process is gone: fail everything now and in the future. */
  failAll(error: Error): void {
    this.dead = error;
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
  }

  private handleLine(line: string): void {
    let msg: { id: number; result?: unknown; error?: { message: string; code?: string } };
    try {
      msg = JSON.parse(line);
    } catch {
      console.error("[engine] unparsable line:", line.slice(0, 200));
      return;
    }
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    if (msg.error) p.reject(Object.assign(new Error(msg.error.message), { code: msg.error.code }));
    else p.resolve(msg.result);
  }
}
