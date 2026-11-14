# M0 — Foundations & VoTT Compatibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A desktop app that opens (or creates) a VoTT project with one or more videos, navigates frames on the 15 fps grid, shows existing polygons read-only, and exports `vott-json-export` identical to VoTT.

**Architecture:** Python engine (`engine/`, package `prolabeller`) owns all VoTT format logic, video decoding and export; it runs as a child process of Electron speaking newline-delimited JSON-RPC over stdio. Electron app (`app/`) is a thin React UI. Project JSON is kept as raw ordered dicts so unknown fields survive round-trips byte-for-byte.

**Tech Stack:** Python 3.13, uv, PyAV, NumPy, Pillow, cryptography, pytest · Node 25, Electron, electron-vite, React, TypeScript, vitest.

**Spec:** `../human/PLAN.md`, format contract `docs/vott-format.md`.

## Global Constraints
- Output must be VoTT 2.2.0-compatible exactly as in `docs/vott-format.md`; serialization `json.dumps(obj, indent=4, ensure_ascii=False)`, no trailing newline.
- No patient data in git: no videos, frames, real projects or case IDs. Real-data tests read `PROLABELLER_GOLDEN_DIR` and skip when unset.
- No network listener: UI↔engine over stdio only.
- UI text in English. macOS Apple Silicon first; no macOS-only code paths in the engine.
- Default frame extraction rate 15 fps.

## File Structure
```
.gitignore, README.md
engine/pyproject.toml
engine/src/prolabeller/__init__.py
engine/src/prolabeller/jsonio.py          read_json / write_json (VoTT byte format)
engine/src/prolabeller/vott/ids.py        encode_file_uri, asset_id, js_number, snap_timestamp, make_video_asset, make_frame_asset
engine/src/prolabeller/vott/crypto.py     encrypt / decrypt (CryptoJS-compatible), generate_key
engine/src/prolabeller/vott/project.py    VottProject, load_project, create_project
engine/src/prolabeller/vott/export.py     export_vott_json
engine/src/prolabeller/video/frames.py    VideoInfo, probe, FrameReader
engine/src/prolabeller/rpc.py             stdio JSON-RPC server + method table
engine/tests/conftest.py                  synthetic video + synthetic VoTT project fixtures
engine/tests/test_*.py
app/ (electron-vite: src/main, src/preload, src/renderer)
```

---

### Task 1: Repo scaffolding
**Files:** `.gitignore`, `README.md`, `engine/pyproject.toml`, `engine/src/prolabeller/__init__.py`, `engine/tests/test_smoke.py`
- [ ] `.gitignore`: `*.mp4 *.mov *.mkv *.avi *.jpg *.vott *-asset.json vott-json-export/ .venv/ node_modules/ out/ dist/ __pycache__/ .DS_Store *.pdf` (protocol PDF stays local).
- [ ] `uv init --package`-style pyproject, deps `av numpy pillow cryptography`, dev `pytest`; script `prolabeller-engine = prolabeller.rpc:main`.
- [ ] `test_smoke.py`: `import prolabeller; assert prolabeller.__version__`. Run `uv run pytest` → PASS. Commit.

### Task 2: JSON I/O + asset identity (`jsonio.py`, `vott/ids.py`)
**Produces:** `read_json(path)->dict`, `write_json(path, obj)`, `encode_file_uri(path:str)->str`, `asset_id(uri)->str`, `js_number(x:float)->str`, `snap_timestamp(t, fps=15)->float`, `make_video_asset(file_path:Path, width, height)->dict`, `make_frame_asset(video_asset:dict, t:float, fps=15)->dict`.
Tests (`test_ids.py`):
```python
def test_encode_file_uri_matches_js_encodeURI():
    assert encode_file_uri("/Users/a/AI - x & y/AI-01 · Z/v.mp4") == "file:/Users/a/AI%20-%20x%20&%20y/AI-01%20%C2%B7%20Z/v.mp4"
    assert encode_file_uri(r"C:\v\a#b?.mp4") == "file:C:/v/a%23b%3F.mp4"
def test_js_number():
    assert [js_number(x) for x in (8.0, 42.4, 80.466667, 0.066667, 0.0)] == ["8", "42.4", "80.466667", "0.066667", "0"]
def test_snap_timestamp():
    assert snap_timestamp(80.47) == 80.466667 and snap_timestamp(8.0) == 8 and snap_timestamp(1/15) == 0.066667
def test_frame_asset_quirks():
    v = make_video_asset(Path("/d/v.mp4"), 1920, 1080)
    f = make_frame_asset(v, 80.466667)
    assert f["name"] == "v.mp4#t=80.466667" and f["format"] == "466667" and f["type"] == 3
    assert f["id"] == hashlib.md5(b"file:/d/v.mp4#t=80.466667").hexdigest()
    assert list(f) == ["format","id","name","path","size","state","type","parent","timestamp"]  # .vott key order
    assert make_frame_asset(v, 8)["format"] == "mp4"
def test_write_json_byte_format(tmp_path): ...  # no trailing newline, raw "·"
```
- [ ] write tests → FAIL → implement → PASS → commit.

### Task 3: CryptoJS-compatible crypto (`vott/crypto.py`)
**Produces:** `generate_key()->str` (base64 32 bytes), `encrypt(message:str, secret:str)->str`, `decrypt(payload:str, secret:str)->str`, `encrypt_object`, `decrypt_object`.
- [ ] Generate a reference vector with real crypto-js (`node` + `npm i crypto-js` in scratch dir) and hard-code it in `test_crypto.py`; tests: decrypt(vector)==message, decrypt(encrypt(m))==m, iv is 24 bytes hex. PASS → commit.

### Task 4: Project load/save (`vott/project.py`)
**Produces:**
```python
class VottProject:
    folder: Path; data: dict; metadata: dict[str, dict]   # assetId -> -asset.json content
    name -> str; fps -> int; tags -> list[dict]
    videos() -> list[dict]                 # type==2 assets, .vott order
    frames(video_id) -> list[dict]          # type==3 assets of that video, sorted by timestamp
    regions(asset_id) -> list[dict]
    save() -> None                          # writes .vott + every metadata file, byte-identical if unchanged
def load_project(folder: Path) -> VottProject   # exactly one *.vott required
def create_project(name, video_paths: list[Path], target: Path, fps=15, tags=()) -> tuple[VottProject, dict]  # returns (project, {"name","key"} token)
```
Tests: synthetic fixture project (built in `conftest.py` from `make_video_asset`/`make_frame_asset`, written with `write_json`): load→save leaves every file byte-identical; `frames()` sorted; `create_project` writes a `.vott` whose connections decrypt with the returned key to `{"folderPath": ...}`, multi-video. Golden test `test_golden.py` (skip without `PROLABELLER_GOLDEN_DIR`): for each project folder, load→save into a copy → byte-identical.

### Task 5: Frame decoding (`video/frames.py`)
**Produces:** `probe(path)->VideoInfo(width,height,duration,fps)`, `FrameReader(path).frame_at(t)->np.ndarray[H,W,3] uint8` (frame whose presentation interval contains `t`, i.e. last frame with `pts_time <= t + 1e-6`, like an HTML5 `<video>` seek), `encode_jpeg(arr, quality=100)->bytes`, `grid(duration, fps=15)->list[float]`.
Test fixture: ffmpeg-generated 30 fps 4 s 320×240 video where frame *i* is solid gray `8*i`. Tests: `frame_at(k/15)` mean ≈ `8*2k`; random seek order gives same result; `grid(4.0)` length 60, last `3.933333`.

### Task 6: Export (`vott/export.py`)
**Produces:** `export_vott_json(project: VottProject, include_images=True, reader_factory=FrameReader) -> Path` writing `vott-json-export/` per contract (asset order, `.jpg` name suffix, deleted keys, file name whitespace→`-`).
Tests: synthetic project export JSON equals hand-computed expected dict and bytes; images exist with correct size and gray level. Golden: export of each AENEAS project == VoTT's `vott-json-export/*-export.json` (byte-identical, written to temp dir), and each exported jpg's best-matching decoded frame among `t-1/fps_video, t, t+1/fps_video` is `t`; PSNR vs VoTT jpg ≥ 35 dB.

### Task 7: stdio JSON-RPC engine (`rpc.py`)
Protocol: one JSON object per line. Request `{"id", "method", "params"}` → `{"id", "result"}` or `{"id", "error": {"message"}}`. Logs to stderr only.
Methods: `ping`, `open_project{folder}`, `create_project{name, videos[], target, fps}`, `project_summary{}` → `{name, fps, tags, videos:[{id,name,width,height,duration,path,exists}], frames:{videoId:[{id,timestamp,state,regions}]}}`, `get_frame{video_id, t}` → `{t, jpeg_b64, width, height}`, `export{}` → `{path, count}`.
Test: spawn `python -m prolabeller.rpc` with subprocess, open synthetic project, `get_frame`, `export`, bad method → error.

### Task 8: Electron app shell (`app/`)
- electron-vite React-TS layout; main spawns engine (`uv run --project ../engine prolabeller-engine` in dev), `EngineClient` (promise per id, line buffer) in main; preload exposes `window.engine.call(method, params)` + `window.dialogs.openFolder/openVideos/saveFolder` with `contextIsolation: true`.
- Screens: **Home** (Open VoTT project / New project from videos), **Editor**: left clip list, center canvas (frame + read-only polygon overlay in tag colors), right tags list, bottom timeline (15 fps grid, markers on tagged frames), banner with timestamp + state; keys `←/→` ±1 frame, `Shift+←/→` prev/next tagged frame, `Home/End`; toolbar **Export**.
- Tests (vitest): `EngineClient` line parsing/correlation; `timeline.ts` (`indexToTime`, `timeToIndex`, `nextTagged`) pure functions.
- Manual check: `npm run dev`, open fixture + an AENEAS project, navigate, export.

### Task 9: Acceptance on real data + walkthrough
- [ ] `PROLABELLER_GOLDEN_DIR=…/AI-01 · AENEAS/video_labelled uv run pytest` all green.
- [ ] Re-open a ProLabeller-saved copy in VoTT (manual, by the user).
- [ ] README: dev setup, run, tests. Walkthrough of the Python modules for the user.
