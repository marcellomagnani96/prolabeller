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

Per-machine settings (recent projects, VoTT security tokens of projects created here, locations of moved
videos) live in Electron's userData folder, never in project folders.
