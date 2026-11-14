import type { EngineReply } from "../../shared/types";

export class EngineError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** Call the Python engine; throws EngineError (with `code`, e.g. "project_changed"). */
export async function call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  const reply: EngineReply = await window.engine.call(method, params);
  if (!reply.ok) throw new EngineError(reply.message, reply.code);
  return reply.result as T;
}
