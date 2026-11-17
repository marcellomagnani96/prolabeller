// Stage the engine for the installed app in ~/.cache/prolabeller/builds/stage/engine: a relocatable Python
// (python-build-standalone, managed by uv) with the engine installed as a normal package and the exact versions of
// uv.lock (PyTorch for arm64, SAM 2 at the pinned commit, PyAV, OpenCV…). No dev tools (pytest).
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { ENGINE_SRC, PYTHON_VERSION, STAGE } from "./lib/paths.mjs";

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", ...opts });

export async function buildEngine() {
  mkdirSync(STAGE, { recursive: true });
  run("uv", ["python", "install", PYTHON_VERSION, "--managed-python"]);
  const exe = execFileSync("uv", ["python", "find", PYTHON_VERSION, "--managed-python"], { encoding: "utf8" }).trim();
  const root = dirname(dirname(realpathSync(exe))); // …/cpython-3.13.9-macos-aarch64-none
  const engine = join(STAGE, "engine");
  rmSync(engine, { recursive: true, force: true });
  cpSync(root, engine, { recursive: true, verbatimSymlinks: true });
  const py = join(engine, "bin", "python3");
  const req = join(STAGE, "requirements.txt");
  run("uv", ["export", "--project", ENGINE_SRC, "--frozen", "--no-dev", "--no-hashes", "--no-emit-project", "--format", "requirements-txt", "-o", req]);
  const env = { ...process.env, SAM2_BUILD_CUDA: "0" }; // SAM 2's CUDA extension is for NVIDIA only
  run("uv", ["pip", "install", "--python", py, "--break-system-packages", "-r", req], { env });
  run("uv", ["pip", "install", "--python", py, "--break-system-packages", "--no-deps", ENGINE_SRC], { env });
  // the staged Python must import everything on its own, with no PYTHONPATH and no user site-packages
  run(py, ["-c", "import prolabeller.rpc, torch, sam2, av, cv2, openpyxl; print('engine ok, torch', torch.__version__, 'mps', torch.backends.mps.is_available())"],
    { env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME, PYTHONNOUSERSITE: "1" } });
  return engine;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await buildEngine();
