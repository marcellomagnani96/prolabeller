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
`PYTHONPATH=src` is needed on macOS when the repo sits in an iCloud-synced folder: `.venv` gets the
"hidden" flag and Python 3.13 ignores hidden `.pth` files (the editable install).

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
