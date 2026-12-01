import { ChildProcess, spawn } from "node:child_process";
import { app } from "electron";
import { EngineClient } from "./engineClient";
import { engineLaunch } from "./enginePaths";

/**
 * Start the engine (see enginePaths.ts) and connect a client to its stdio. stderr goes to the terminal and onStderr
 * (the log), together with the app's own lines about the engine ("[app] …"). onError: the engine could not be started.
 */
export function startEngine(
  onExit: (code: number | null) => void,
  onStderr: (text: string) => void = () => {},
  onError: (message: string) => void = () => {},
): { client: EngineClient; proc: ChildProcess } {
  const l = engineLaunch({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath(), env: process.env });
  const proc = spawn(l.command, l.args, { cwd: l.cwd, env: l.env, stdio: ["pipe", "pipe", "pipe"] });
  const client = new EngineClient((line) => proc.stdin?.write(line));
  proc.stdout?.setEncoding("utf8");
  proc.stdout?.on("data", (chunk: string) => client.feed(chunk));
  proc.stderr?.setEncoding("utf8");
  proc.stderr?.on("data", (chunk: string) => {
    onStderr(chunk); // first: the log must get the line even if the terminal cannot take it
    try {
      process.stderr.write(chunk);
    } catch {
      // a Finder-launched app may have no usable terminal
    }
  });
  proc.on("error", (err) => {
    const message = `cannot start engine (${l.command}): ${err.message}`;
    onStderr(`[app] ${message}\n`);
    client.failAll(new Error(message));
    onError(message);
  });
  proc.on("exit", (code, signal) => {
    onStderr(`[app] engine exited (code ${code}, signal ${signal})\n`);
    client.failAll(new Error(`engine exited with code ${code}`));
    onExit(code);
  });
  return { client, proc };
}
