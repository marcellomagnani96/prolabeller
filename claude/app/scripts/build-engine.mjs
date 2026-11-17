// Stage the engine for the installed app in ~/.cache/prolabeller/builds/stage/engine: a relocatable Python
// (python-build-standalone, managed by uv) with the engine installed as a normal package and the exact versions of
// uv.lock (PyTorch for arm64, SAM 2 at the pinned commit, PyAV, OpenCV…). No dev tools (pytest).
// The bytecode is precompiled here (hash-based, never checked): the installed app is signed and must not write into itself.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { ENGINE_SRC, PYTHON_VERSION, sitePackages, STAGE } from "./lib/paths.mjs";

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
  run("uv", ["export", "--project", ENGINE_SRC, "--locked", "--no-dev", "--no-hashes", "--no-emit-project", "--format", "requirements-txt", "-o", req]);
  const env = { ...process.env, SAM2_BUILD_CUDA: "0" }; // SAM 2's CUDA extension is for NVIDIA only
  run("uv", ["pip", "install", "--python", py, "--break-system-packages", "-r", req], { env });
  run("uv", ["pip", "install", "--python", py, "--break-system-packages", "--no-deps", ENGINE_SRC], { env });
  // Nothing of this machine may travel inside the app: the console scripts in bin/ (pip, torchrun, …) start with the
  // absolute path of the build machine, and pip records the repo path in the engine's direct_url.json.
  for (const f of readdirSync(join(engine, "bin"))) if (!f.startsWith("python")) rmSync(join(engine, "bin", f), { recursive: true, force: true });
  const site = sitePackages(engine);
  for (const d of readdirSync(site).filter((n) => /^prolabeller-.*\.dist-info$/.test(n))) rmSync(join(site, d, "direct_url.json"), { force: true });
  // Precompile all Python code, so that the installed (signed) app never has to write bytecode into itself: drop the
  // bytecode that came with the stdlib, then compile everything as unchecked-hash (valid whatever the file dates are,
  // which electron-builder resets). -s/-p keep the build machine's path out of the .pyc files (shown as /lib/…).
  // _sysconfigdata is left out: its .pyc would only be one more copy of the uv path (Python compiles it in memory when needed).
  // PYTHONDONTWRITEBYTECODE: compileall itself imports stdlib modules; without it Python would write ordinary
  // timestamp .pyc files for those (with the build path inside) and compileall would then consider them up to date.
  // Any file that fails to compile fails the build; with the locked packages there is none.
  run("find", [engine, "-name", "__pycache__", "-type", "d", "-prune", "-exec", "rm", "-rf", "{}", "+"]);
  run(py, ["-m", "compileall", "-q", "-j", "0", "--invalidation-mode", "unchecked-hash", "-s", engine, "-p", "/", "-x", "_sysconfigdata", join(engine, "lib")],
    { env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME, PYTHONNOUSERSITE: "1", PYTHONDONTWRITEBYTECODE: "1" } });
  // the staged Python must import everything on its own, from the precompiled files, with no PYTHONPATH and no user site-packages
  run(py, ["-c", "import prolabeller.rpc, torch, sam2, av, cv2, openpyxl; print('engine ok, torch', torch.__version__, 'mps', torch.backends.mps.is_available())"],
    { env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME, PYTHONNOUSERSITE: "1", PYTHONDONTWRITEBYTECODE: "1" } });
  return engine;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await buildEngine();
