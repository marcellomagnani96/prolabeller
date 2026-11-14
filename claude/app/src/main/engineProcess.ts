import { ChildProcess, spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { app } from "electron";
import { EngineClient } from "./engineClient";

/** Where the Python engine lives. Dev: ../engine next to the app. (Packaging comes in M4.) */
function engineDir(): string {
  return process.env.PROLABELLER_ENGINE_DIR ?? resolve(app.getAppPath(), "..", "engine");
}

/** Start `python -m prolabeller.rpc` through uv and connect a client to its stdio. */
export function startEngine(onExit: (code: number | null) => void): { client: EngineClient; proc: ChildProcess } {
  const dir = engineDir();
  const uv = process.env.PROLABELLER_UV ?? "uv";
  const proc = spawn(uv, ["run", "--project", dir, "python", "-m", "prolabeller.rpc"], {
    cwd: dir,
    // PYTHONPATH: see README (hidden .pth files in iCloud folders on macOS).
    env: { ...process.env, PYTHONPATH: join(dir, "src"), PYTHONUNBUFFERED: "1" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const client = new EngineClient((line) => proc.stdin?.write(line));
  proc.stdout?.setEncoding("utf8");
  proc.stdout?.on("data", (chunk: string) => client.feed(chunk));
  proc.stderr?.setEncoding("utf8");
  proc.stderr?.on("data", (chunk: string) => process.stderr.write(chunk));
  proc.on("error", (err) => client.failAll(new Error(`cannot start engine (${uv}): ${err.message}`)));
  proc.on("exit", (code) => {
    client.failAll(new Error(`engine exited with code ${code}`));
    onExit(code);
  });
  return { client, proc };
}
