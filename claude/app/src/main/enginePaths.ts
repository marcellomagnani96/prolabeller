// How to start the Python engine. Development: `uv run` in ../engine next to the app (as since M0).
// Installed app: the Python bundled in Resources/engine, with the SAM weights in Resources/models; no uv, no network.
import { join, resolve } from "node:path";

export interface EngineLaunch {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export function engineLaunch(o: { packaged: boolean; resourcesPath: string; appPath: string; env: NodeJS.ProcessEnv }): EngineLaunch {
  if (o.packaged) {
    const dir = join(o.resourcesPath, "engine");
    // PYTHONDONTWRITEBYTECODE: the app is signed; Python must not write __pycache__ into it (the bytecode is precompiled at build time)
    const env: NodeJS.ProcessEnv = { ...o.env, PROLABELLER_MODELS_DIR: join(o.resourcesPath, "models"), PYTHONUNBUFFERED: "1", PYTHONNOUSERSITE: "1", PYTHONDONTWRITEBYTECODE: "1" };
    delete env.PYTHONPATH; // a Python set up on the user's Mac must not leak into the bundled one
    delete env.PYTHONHOME;
    return { command: join(dir, "bin", "python3"), args: ["-m", "prolabeller.rpc"], cwd: dir, env };
  }
  const dir = o.env.PROLABELLER_ENGINE_DIR ?? resolve(o.appPath, "..", "engine");
  return {
    command: o.env.PROLABELLER_UV ?? "uv",
    args: ["run", "--project", dir, "python", "-m", "prolabeller.rpc"],
    cwd: dir,
    // PYTHONPATH: see COMMANDS.md (hidden .pth files in iCloud folders on macOS).
    env: { ...o.env, PYTHONPATH: join(dir, "src"), PYTHONUNBUFFERED: "1" },
  };
}
