// Folders shared by the build scripts. Big files stay outside the repo (it sits on an iCloud Desktop).
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const APP_DIR = resolve(fileURLToPath(new URL("../..", import.meta.url)));
export const ENGINE_SRC = resolve(APP_DIR, "..", "engine");
export const REPO_ROOT = resolve(APP_DIR, "..", "..");
export const HOME_CACHE = join(homedir(), ".cache", "prolabeller");
export const BUILDS = join(HOME_CACHE, "builds");
export const STAGE = join(BUILDS, "stage");
export const MODELS_DIR = process.env.PROLABELLER_MODELS_DIR ?? join(HOME_CACHE, "models");
export const MODEL_FILES = ["sam2.1_hiera_large.pt", "sam2.1_hiera_base_plus.pt"];
export const PYTHON_VERSION = "3.13.9";
