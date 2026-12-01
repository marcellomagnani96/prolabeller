# ProLabeller — commands

Labeling tool for intraoperative video, built for the AENEAS project and **compatible with VoTT 2.2.0**
(it reads and writes the same project files and produces the same export).

All commands below start from this folder (`claude/`). The map of the project is in
[`../human/README.md`](../human/README.md). Kept up to date every time a script or command changes.

```bash
cd ~/Desktop/Progetti/"AI - artificial intelligence & software"/"AI-06 · ProLabeller"/claude
```

- Specification and milestones: [`../human/PLAN.md`](../human/PLAN.md)
- VoTT format contract: [`docs/vott-format.md`](docs/vott-format.md)
- Plans: [`docs/superpowers/plans/`](docs/superpowers/plans/)

## Layout
- `engine/` — Python engine (VoTT format, video decoding, export, later AI). Managed with `uv`.
- `app/` — Electron desktop app (UI). Talks to the engine over stdio, no network ports.
  The app finds the engine as `../engine` next to it, so the two folders stay side by side.

## Patient data
Videos, frames, real projects and case IDs **never** go into git (see `.gitignore`).
Tests on real data read the folder from `PROLABELLER_GOLDEN_DIR` and are skipped otherwise.

## Development

### Python environment (once, before the first `uv sync`)
The repo sits in an iCloud-synced folder, and the engine virtualenv is large (PyTorch: over 1 GB), so it lives
outside the repo, in `~/.cache/prolabeller/engine-venv`, and `engine/.venv` is a symlink to it. Create it
**before** running `uv sync` for the first time (on a fresh clone a plain `uv sync` would build a real `.venv`
inside iCloud):
```bash
cd engine
uv venv ~/.cache/prolabeller/engine-venv --python 3.13
rm -rf .venv && ln -s ~/.cache/prolabeller/engine-venv .venv
uv sync                                 # keeps the symlink; later, rerun it after pulling dependency changes
```
If the project folder is moved or renamed, run `uv sync --reinstall` in `engine/`: the environment's commands
(`pytest`, `prolabeller-engine`) remember the old path of the folder and stop working until then.

### Tests
```bash
cd engine
PYTHONPATH=src uv run pytest            # unit tests (synthetic data only)

# acceptance tests on real VoTT projects (never committed):
PROLABELLER_GOLDEN_DIR=".../AI-01 · AENEAS/video_labelled" \
PROLABELLER_GOLDEN_VIDEO_DIR=".../AI-01 · AENEAS/video_raw" \
PYTHONPATH=src uv run pytest -k golden
```
Note (2026-11-10): the `vott-json-export` of one of the two golden cases was overwritten by a ProLabeller export
(before exports became non-destructive). Its JSON was byte-identical to VoTT's, but that golden test now
compares against ProLabeller output; the other case still holds the original VoTT export.

Exports never overwrite: an existing `vott-json-export` is renamed `vott-json-export.previous-<timestamp>`.

`PYTHONPATH=src` was needed when `.venv` sat inside the iCloud-synced repo (it gets the "hidden" flag and
Python 3.13 ignores hidden `.pth` files, i.e. the editable install). With the environment outside the repo it
is normally redundant, but harmless.

### SAM weights (dev)
The seed tool (M2) uses SAM 2.1. PyTorch, SAM 2 (pinned to a commit) and OpenCV are normal engine dependencies
(installed by `uv sync` in the environment above); the model weights (about 1.2 GB) are not in git and live
outside the repo:
```bash
mkdir -p ~/.cache/prolabeller/models && cd ~/.cache/prolabeller/models
for f in sam2.1_hiera_large.pt sam2.1_hiera_base_plus.pt; do
  curl -fL -o "$f.part" "https://dl.fbaipublicfiles.com/segment_anything_2/092824/$f" && mv "$f.part" "$f"
done
ls -lh
```
M3 propagation uses the same weights (SAM 2.1 video predictor); nothing else to install.

### Desktop app
```bash
cd app
npm install
npm run dev          # Electron with hot reload; starts the engine via `uv run` from ../engine
npm test             # unit tests (engine client, timeline)
npm run typecheck
```
Dev smoke run (opens a project, takes screenshots, quits):
`PROLABELLER_OPEN=<project folder> PROLABELLER_SMOKE_DIR=<out dir> npx electron-vite preview`

**Seed tools (M2).** `A` = SAM 2.1: click marks part of the structure, ⌥+click marks what is not part of it,
drag draws a box. `G` = Grow: click inside the structure and adjust the Tolerance slider. The Detail slider sets
the vertices per polygon. Enter confirms the seed with the active label, Esc cancels, Backspace removes the last
input. The SAM bar has a model dropdown (`auto` or an installed size), remembered per computer. `auto` uses
large with Apple GPU (MPS) or NVIDIA (CUDA), and base+ on CPU only. Weights are read from
`~/.cache/prolabeller/models` (override with `PROLABELLER_MODELS_DIR`, see [SAM weights (dev)](#sam-weights-dev));
the app never downloads them. `PROLABELLER_DEVICE=cpu` simulates a computer without acceleration.
Timing (prints numbers only, saves nothing): `cd engine && PYTHONPATH=src uv run python scripts/bench_sam.py auto cpu`
uses synthetic frames; with `PROLABELLER_BENCH_VIDEO=<video>` it uses real frames.
Requirements: the engine depends on PyTorch, whose macOS wheels exist for Apple Silicon (macOS 14+) only, so
Intel Macs are not supported for now (`uv sync` fails there; M4 may make PyTorch optional so that Grow alone could
run); Windows and NVIDIA packaging comes in M4. On macOS the engine log may show an objc warning
`Class AVFFrameReceiver is implemented in both … cv2 … av …`: it is known and harmless (OpenCV and PyAV each
bundle ffmpeg; ProLabeller decodes video with PyAV only and never uses `cv2.VideoCapture`).

**Propagation and review (M3).** Keys: `P` propagates the labelled frame forward over the next N frames, `⇧P`
backward (N is the field in the bar above the video: type it, then Enter or click away to keep it; Esc restores the
last value; 1–100, remembered per computer). `[` and `]` mark the start and the end of an interval between two of
your labelled frames, then "Propagate interval" fills the frames between them (Esc clears the marks). A structures
popup asks which labels to propagate. On a propagated frame, `Enter` accepts it and `Del` / `Backspace` rejects it, with any tool
(with Select and a region selected, `Del` deletes that region instead and the frame becomes "corrected"); the review strip
under the timeline filters suspicious / to review frames, and "Promote & re-propagate" makes the propagated frame you
are on a starting point and propagates again around it. `⌘Z` undoes a review step; for a whole propagation it first asks "Sei sicuro di voler annullare la
propagazione?" and removes only the frames not yet reviewed; `⇧⌘Z` redoes review steps. **The Polygon tool is now on
`D`** (`P` is propagate). Every key also has a button. Propagated frames are normal VoTT polygons; the review state
lives only in the `<name>.prolabeller.json` file next to the project. Export asks what to do with frames not reviewed
yet ("Save all" or "Save reviewed only"; Esc = reviewed only) and remembers the choice for the project. If SAM fails to
load, a "Retry SAM" button appears in the toolbar. The long-interval warning appears above 30 frames; the editor
opens the review on the first suspicious frame.

Per-machine settings (recent projects, VoTT security tokens of projects created here, locations of moved
videos) live in Electron's userData folder, never in project folders: `~/Library/Application Support/ProLabeller`
for the installed app, `…/ProLabeller Dev` for the development app (created the first time as a copy of the
installed app's settings). On macOS the development app is called **ProLabeller Dev** in the menu bar and the Dock:
`npm install` runs `scripts/dev-app-name.mjs`, which renames node_modules' `Electron.app` (rerun it by hand with
`node scripts/dev-app-name.mjs` if the Dock still says Electron).

The app's log (engine messages and app errors, with date and time; never images) is
`~/Library/Logs/ProLabeller/prolabeller.log` (`…/ProLabeller Dev/` in development), opened from Help → Show Log
Files. Past 5 MB it becomes `prolabeller.old.log`; two files at most.

### Style lab (M4, temporary)
In development builds (`npx electron-vite dev`) a **Style lab** button (bottom right) opens a panel to try fonts,
colours, icons, shapes and layouts live. The look lives in `app/src/renderer/src/theme/theme.ts`.
Icons are chosen by meaning in `theme/icon-names.json`; after editing it, rebuild the bundled subset:
```bash
cd app && node scripts/icons.mjs              # or: node scripts/icons.mjs --find <word> to look up icon names
```

### Installer (M4)
```bash
cd app && npm run build:engine    # stages the engine in ~/.cache/prolabeller/builds/stage/engine
```
It builds a relocatable Python 3.13.9 (from uv) with the engine and the exact versions of `engine/uv.lock`
(PyTorch for arm64, SAM 2 at the pinned commit, PyAV, OpenCV; no pytest). It needs internet the first time
(uv downloads Python and the packages); the next runs use uv's cache. The Python bytecode is precompiled (the signed app must never write into itself). The result is about 1.1 GB.

```bash
cd app && npm run dist            # builds ~/.cache/prolabeller/builds/<version>/ProLabeller-<version>.dmg
```
`npm run dist` does everything in one go: engine staging (the step above), third-party licences, the electron-vite
build, and electron-builder. The installer is for Macs with an M chip, macOS 14 (Sonoma) or later (`MIN_MACOS` in `app/scripts/lib/paths.mjs`; the build fails if a staged wheel needs a newer macOS), with an ad-hoc signature
(no Apple Developer certificate: on first opening, System Settings → Privacy & Security → Open Anyway). It needs
the two SAM weights in `~/.cache/prolabeller/models` (see "SAM weights (dev)"); internet only the first time
(Python, packages and the Electron zip are downloaded once). The unpacked app is next to the dmg, in
`mac-arm64/ProLabeller.app`. The big files (engine, installer) stay outside the repo; the only thing written inside it is
the git-ignored `app/out/` of the electron-vite build.

```bash
cd app && npm run deliver         # copies the checked dmg to ../human/results/package/<date>_<version>/ with release-notes.md
```
Run it after the checks. It keeps only the latest version in `human/results/package/` (the folder is on the
iCloud-synced Desktop, which is intended: it is what the user sends to colleagues). The dmg is git-ignored, never
committed. It ends by printing a `gh release create v<version> …` command that archives the dmg and the notes in
GitHub Releases: run it only with the user's OK, and only after `main` is pushed to the private repo. The text of
the notes is `app/scripts/release-notes.md` (`{version}` is replaced); the install guide in the root `README.md`
repeats it, so edit both together.
