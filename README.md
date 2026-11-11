# ProLabeller

Labeling tool for intraoperative video, built for the AENEAS project and **compatible with VoTT 2.2.0**
(it reads and writes the same project files and produces the same export).

- Specification: [`docs/spec.md`](docs/spec.md)
- VoTT format contract: [`docs/vott-format.md`](docs/vott-format.md)
- Plans: [`docs/superpowers/plans/`](docs/superpowers/plans/)

## Layout
- `engine/` — Python engine (VoTT format, video decoding, export, later AI). Managed with `uv`.
- `app/` — Electron desktop app (UI). Talks to the engine over stdio, no network ports.

## Patient data
Videos, frames, real projects and case IDs **never** go into git (see `.gitignore`).
Tests on real data read the folder from `PROLABELLER_GOLDEN_DIR` and are skipped otherwise.

## Development
```bash
cd engine
uv sync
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

`PYTHONPATH=src` is needed on macOS when the repo sits in an iCloud-synced folder: `.venv` gets the
"hidden" flag and Python 3.13 ignores hidden `.pth` files (the editable install).

### SAM weights (dev)
The seed tool (M2) uses SAM 2.1. PyTorch, SAM 2 (pinned to a commit) and OpenCV are normal engine dependencies
(`uv sync`); the model weights (about 1.2 GB) are not in git and live outside the repo:
```bash
mkdir -p ~/.cache/prolabeller/models && cd ~/.cache/prolabeller/models
for f in sam2.1_hiera_large.pt sam2.1_hiera_base_plus.pt; do
  curl -fL -o "$f.part" "https://dl.fbaipublicfiles.com/segment_anything_2/092824/$f" && mv "$f.part" "$f"
done
ls -lh
```
Because the repo sits in an iCloud-synced folder, the engine virtualenv also lives outside it, and
`engine/.venv` is a symlink to it (`uv sync` keeps the symlink):
```bash
cd engine
uv venv ~/.cache/prolabeller/engine-venv --python 3.13
rm -rf .venv && ln -s ~/.cache/prolabeller/engine-venv .venv
uv sync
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

Per-machine settings (recent projects, VoTT security tokens of projects created here, locations of moved
videos) live in Electron's userData folder, never in project folders.
