# M3 — Temporal Propagation + Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From the user's labelled frames, let SAM 2.1 video propose the same structures on nearby frames (from the current frame, or over a chosen interval), then review them fast on a strip under the video.

**Architecture:** The engine plans which frames to fill (pure logic), decodes them with PyAV, tracks each tag's mask with the SAM 2.1 video predictor on the existing seed worker thread, turns masks into polygons with the M2 helper and keeps the result in memory until the app applies it. Applying writes ordinary VoTT polygons through the same code path as `set_frame_regions`; review state lives only in the sidecar. The app gets a propagation bar above the video, a review strip under the timeline (layout version 1), modal dialogs, and one Undo step per propagation.

**Tech Stack:** Python 3.13 · PyTorch (MPS / CUDA / CPU) · `sam2` (pinned, video predictor) · OpenCV · PyAV · pytest · Electron + React + TypeScript · vitest.

**Spec:** `docs/superpowers/specs/2026-11-15-m3-propagation-design.md` (read it first) · `../human/PLAN.md` · `docs/vott-format.md` · chosen layout: `../human/mockups/2026-11-15_m3-layout-prova.html`, version 1.

## Global Constraints
- VoTT compatibility is non-negotiable: propagated polygons are normal `POLYGON` regions `{id, type, tags, boundingBox, points}` written through `vott.edit.set_frame_regions`. Review state goes **only** into the sidecar (`<name>.prolabeller.json`).
- A propagation never writes on a user frame. User frame = a frame with ≥ 1 region whose review state is absent, `accepted` or `corrected`. Every other frame (empty, `todo`, `rejected`) may be written.
- Patient data never enters git: no videos, frames, real projects, overlays of real frames, case IDs. Spike output goes to the session scratchpad only.
- No network from the app/engine. Weights stay in `~/.cache/prolabeller/models/` (`PROLABELLER_MODELS_DIR` overrides).
- Decode video **only with PyAV** (`FrameReader`), never `cv2.VideoCapture`. `FrameReader` is not thread-safe: the worker opens its own.
- PyTorch / `sam2` are imported only in `engine/src/prolabeller/seed/sam.py` (the tracker module); nothing else in the engine imports them.
- Every keyboard command also has a clickable button. Keys: `P` propagate forward, `Shift+P` back, `[` interval start, `]` interval end, `Enter` accept, `Delete`/`Backspace` reject (no region selected) or delete the selected region, `⌘Z` undo. **The Polygon tool moves from `P` to `D`.**
- UI text in English, except the undo confirmation, which the user wrote: "Sei sicuro di voler annullare la propagazione?".
- Defaults: N = 10 (1–100, remembered on the computer); long-stretch warning above 30 frames; Detail = the M2 slider value (default 30).
- Tests run with `cd engine && PYTHONPATH=src uv run pytest` and `cd app && npm test && npm run typecheck`.

## File Structure
| File | Responsibility |
|---|---|
| `engine/src/prolabeller/seed/masks.py` | + `polygons_to_mask` (inverse of `mask_to_polygons`) |
| `engine/src/prolabeller/seed/plan.py` | which frames to fill, from which anchors (pure) |
| `engine/src/prolabeller/seed/review.py` | suspicion rules, nearest-anchor merge (pure) |
| `engine/src/prolabeller/seed/propagate.py` | run a plan: decode, track per side, merge, polygons (no torch) |
| `engine/src/prolabeller/seed/sam.py` | `SamSeeder` built on the video predictor; + `track`, `release` (only torch/sam2 importer) |
| `engine/src/prolabeller/seed/service.py` | + `propagate`, `propagation_progress`, `cancel_propagation`, `retry`; release old model on swap |
| `engine/src/prolabeller/sidecar.py` | + `propagation` / `runs` / `export_unreviewed`, review state helpers |
| `engine/src/prolabeller/vott/export.py` | + `exclude` frame ids |
| `engine/src/prolabeller/rpc.py` | propagation + review RPCs, "corrected" marking, export option, `seed_retry` |
| `app/src/shared/types.ts` | `Review`, `PropagationPlan`, `PropagationRun`, `propagateN` setting |
| `app/src/main/settings.ts`, `app/src/main/index.ts`, `app/src/preload/index.ts` | remembered N |
| `app/src/renderer/src/history.ts` | `Change` union: frame / propagation / review |
| `app/src/renderer/src/propagation.ts` | pure UI logic: strip cells, filters, next frame, banner, keys, interval |
| `app/src/renderer/src/components/PropagationBar.tsx` | bar above the video |
| `app/src/renderer/src/components/ReviewStrip.tsx` | strip under the timeline |
| `app/src/renderer/src/components/PropagationDialogs.tsx` | structures popup, progress, confirm |
| `app/src/renderer/src/components/Timeline.tsx` | + interval highlight |
| `app/src/renderer/src/components/Editor.tsx` | wiring, keys, flows, export choice, SAM Retry |
| `app/src/renderer/src/styles.css` | styles of the above |

---

### Task 1: Feasibility spike (CHECKPOINT with the user)

**Files:**
- Create (throwaway, NOT committed): `<scratchpad>/spike_propagate.py`, overlays in `<scratchpad>/spike_out/`

**Interfaces:**
- Produces, reported to the user and written into this plan before Task 5: (a) the video predictor runs on MPS from in-memory PyAV frames; (b) `SAM2ImagePredictor` works on the video model (one model in memory); (c) seconds per tracked frame (large, MPS; base+, CPU); (d) values of the confidence (mean sigmoid inside the mask) and of the area ratio on a real stretch, to fix `MIN_CONFIDENCE` and `AREA_JUMP` in `review.py`.

- [ ] **Step 1: Write the spike script**

```python
"""Throwaway (M3 spike): SAM 2.1 video from PyAV frames, started from a VoTT polygon. Prints numbers only;
overlays go to the folder given as argv[1] (the session scratchpad, never the repo).

    cd engine && PROLABELLER_SPIKE_PROJECT=".../a real VoTT project folder" \
      PYTHONPATH=src uv run python <scratchpad>/spike_propagate.py <scratchpad>/spike_out [cpu]
"""
import contextlib, os, sys, time
from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image

import sam2.sam2_video_predictor as svp
from sam2.build_sam import build_sam2_video_predictor
from sam2.sam2_image_predictor import SAM2ImagePredictor
from prolabeller.seed.sam import SIZES, models_dir, pick_device
from prolabeller.video.frames import FrameReader
from prolabeller.vott.ids import file_uri_to_path, snap_timestamp
from prolabeller.vott.project import load_project

out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
device = "cpu" if "cpu" in sys.argv[2:] else pick_device()
size = "base_plus" if device == "cpu" else "large"
ckpt, cfg = SIZES[size]
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
model = build_sam2_video_predictor(cfg, str(models_dir() / ckpt), device=device)
image_predictor = SAM2ImagePredictor(model)  # (b): same weights for the seed tool

p = load_project(Path(os.environ["PROLABELLER_SPIKE_PROJECT"]))
video = p.videos()[0]
fps = p.fps
anchor = next(f for f in p.frames(video["id"]) if p.regions(f["id"]) and f["timestamp"] > 2)
t0 = anchor["timestamp"]
ts = [snap_timestamp(t0 + k / fps, fps) for k in range(31)]
with FrameReader(file_uri_to_path(video["path"])) as r:
    frames = [r.frame_at(t) for t in ts]
h, w = frames[0].shape[:2]
sx, sy = w / video["size"]["width"], h / video["size"]["height"]

masks = {}
for reg in p.regions(anchor["id"]):
    m = masks.setdefault(reg["tags"][0], np.zeros((h, w), np.uint8))
    pts = np.round([[q["x"] * sx - 0.5, q["y"] * sy - 0.5] for q in reg["points"]]).astype(np.int32)
    cv2.fillPoly(m, [pts], 1)
tags = sorted(masks)

S = model.image_size
mean = torch.tensor([0.485, 0.456, 0.406])[:, None, None]
std = torch.tensor([0.229, 0.224, 0.225])[:, None, None]
images = torch.zeros(len(frames), 3, S, S)
for n, rgb in enumerate(frames):
    images[n] = (torch.from_numpy(np.asarray(Image.fromarray(rgb).resize((S, S))) / 255.0).permute(2, 0, 1) - mean) / std

@contextlib.contextmanager
def from_memory():
    original = svp.load_video_frames
    svp.load_video_frames = lambda **kw: (images if kw["offload_video_to_cpu"] else images.to(kw["compute_device"]), h, w)
    try:
        yield
    finally:
        svp.load_video_frames = original

with torch.inference_mode():
    with from_memory():
        state = model.init_state(video_path="<memory>")
    for k, tag in enumerate(tags):
        model.add_new_mask(state, frame_idx=0, obj_id=k, mask=masks[tag].astype(bool))
    prev = {tag: int(masks[tag].sum()) for tag in tags}
    times = []
    t_start = time.perf_counter()
    for i, obj_ids, logits in model.propagate_in_video(state, start_frame_idx=0):
        if device == "mps":
            torch.mps.synchronize()
        times.append(time.perf_counter() - t_start)
        t_start = time.perf_counter()
        if i == 0:
            continue
        overlay = frames[i].copy()
        for j, oid in enumerate(obj_ids):
            lg = logits[j, 0]
            m = lg > 0
            conf = float(torch.sigmoid(lg[m]).mean()) if bool(m.any()) else 0.0
            area = int(m.sum())
            ratio = area / prev[tags[oid]] if prev[tags[oid]] else 0
            prev[tags[oid]] = area
            print(f"frame +{i:2d} {tags[oid]:6} conf {conf:.3f} area ×{ratio:.2f}")
            overlay[m.cpu().numpy()] = (overlay[m.cpu().numpy()] * 0.5 + np.array([0, 255, 0]) * 0.5).astype(np.uint8)
        Image.fromarray(overlay).save(out / f"frame_{i:02d}.jpg", quality=80)
print(f"{device} {size}: {np.median(times[2:]):.2f} s/frame (first {times[0]:.2f} s), {len(tags)} tags")

with torch.inference_mode():
    image_predictor.set_image(frames[0])
    m, s, _ = image_predictor.predict(point_coords=np.array([[w / 2, h / 2]], np.float32),
                                      point_labels=np.array([1], np.int32), multimask_output=True)
print("image predictor on the video model: OK", m.shape, float(s.max()))
```

- [ ] **Step 2: Run it on MPS and on CPU** (with a real project path given by the user; never copy the project)

Run: `cd engine && PROLABELLER_SPIKE_PROJECT="<path>" PYTHONPATH=src uv run python <scratchpad>/spike_propagate.py <scratchpad>/spike_out`, then again with `cpu` as last argument.
Expected: one line per frame and tag, a `s/frame` line, "image predictor on the video model: OK".

- [ ] **Step 3: CHECKPOINT — show the user** the timings and open 4–5 overlays from `<scratchpad>/spike_out/` (`open <path>`). Decide together `MIN_CONFIDENCE` and `AREA_JUMP` (start values 0.75 and 1.5). If the time per frame is far above 0.5 s (MPS) or tracking is clearly wrong, stop and rediscuss before Task 2. Write the chosen thresholds into Task 4 Step 3 of this plan; if (a) or (b) failed, rewrite Task 5 accordingly before going on.

- [ ] **Step 4: Delete the spike output** (`rm -rf <scratchpad>/spike_out`) once the user has seen it. Nothing to commit.

---

### Task 2: Polygons → mask

**Files:**
- Modify: `engine/src/prolabeller/seed/masks.py`
- Test: `engine/tests/test_masks.py`

**Interfaces:**
- Produces: `polygons_to_mask(polygons: list[list[dict]], shape: tuple[int, int], scale: tuple[float, float]) -> np.ndarray` (bool, `shape` = frame pixels `(h, w)`, `scale` = frame px per video px `(sx, sy)`).

- [ ] **Step 1: Write the failing tests** (append to `engine/tests/test_masks.py`)

```python
from prolabeller.seed.masks import mask_to_polygons, polygons_to_mask


def test_polygons_to_mask_fills_a_square():
    square = [[{"x": 10.5, "y": 10.5}, {"x": 30.5, "y": 10.5}, {"x": 30.5, "y": 30.5}, {"x": 10.5, "y": 30.5}]]
    m = polygons_to_mask(square, (50, 60), (1.0, 1.0))
    assert m.dtype == bool and m.shape == (50, 60)
    assert m[20, 20] and not m[5, 5] and not m[40, 40]
    assert abs(int(m.sum()) - 21 * 21) <= 21


def test_polygons_to_mask_scales_video_to_frame_pixels():
    square = [[{"x": 20, "y": 20}, {"x": 60, "y": 20}, {"x": 60, "y": 60}, {"x": 20, "y": 60}]]
    m = polygons_to_mask(square, (50, 50), (0.5, 0.5))  # video 100x100 shown as frame 50x50
    assert m[20, 20] and not m[5, 5] and not m[35, 35]


def test_mask_round_trip_keeps_a_disc():
    disc = np.zeros((120, 160), np.uint8)
    cv2.circle(disc, (80, 60), 30, 1, -1)
    back = polygons_to_mask(mask_to_polygons(disc.astype(bool), 60), disc.shape, (1.0, 1.0))
    inter = np.logical_and(back, disc).sum()
    union = np.logical_or(back, disc).sum()
    assert inter / union > 0.95
```

(`numpy as np` and `cv2` are already imported at the top of `test_masks.py`; add them if not.)

- [ ] **Step 2: Run to verify failure**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_masks.py -q`
Expected: FAIL with `ImportError: cannot import name 'polygons_to_mask'`.

- [ ] **Step 3: Implement** (append to `masks.py`)

```python
def polygons_to_mask(polygons: list[list[dict]], shape: tuple[int, int], scale: tuple[float, float]) -> np.ndarray:
    """VoTT polygons (video pixels) → bool mask in frame pixels: the inverse of ``mask_to_polygons``
    (vertices sit on pixel centres, hence the -0.5)."""
    h, w = shape
    sx, sy = scale
    m = np.zeros((h, w), np.uint8)
    for pts in polygons:
        arr = np.array([[p["x"] * sx - 0.5, p["y"] * sy - 0.5] for p in pts])
        cv2.fillPoly(m, [np.round(arr).astype(np.int32)], 1)
    return m.astype(bool)
```

- [ ] **Step 4: Run tests**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_masks.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add engine/src/prolabeller/seed/masks.py engine/tests/test_masks.py
git commit -m "feat(engine): polygons_to_mask, the inverse of mask_to_polygons (M3 start masks)"
```

---

### Task 3: Planning which frames to fill

**Files:**
- Create: `engine/src/prolabeller/seed/plan.py`
- Test: `engine/tests/test_plan.py`

**Interfaces:**
- Produces:
  - `class PlanError(ValueError)` (message shown to the user as is: `ValueError` is already a user error in `rpc.py`).
  - `@dataclass(frozen=True) class Stretch: frames: tuple[int, ...]; left: int | None; right: int | None` — grid indexes to write (ascending); `left` = anchor tracked forward, `right` = anchor tracked backward.
  - `plan_from_frame(anchors: set[int], start: int, direction: int, n: int, total: int) -> list[Stretch]`
  - `plan_interval(anchors: set[int], first: int, last: int) -> list[Stretch]`
  - `plan_promote(anchors: set[int], open_frames: set[int], index: int) -> list[Stretch]` (`open_frames` = `todo` or `rejected`)
  - `longest(stretches: list[Stretch]) -> int`, `frame_count(stretches) -> int`

- [ ] **Step 1: Write the failing tests** (`engine/tests/test_plan.py`)

```python
import pytest

from prolabeller.seed.plan import PlanError, Stretch, frame_count, longest, plan_from_frame, plan_interval, plan_promote


def test_forward_takes_n_frames():
    assert plan_from_frame({10}, 10, +1, 3, 100) == [Stretch((11, 12, 13), 10, None)]


def test_forward_stops_before_a_user_frame_and_at_the_end():
    assert plan_from_frame({10, 13}, 10, +1, 10, 100) == [Stretch((11, 12), 10, None)]
    assert plan_from_frame({98}, 98, +1, 10, 100) == [Stretch((99,), 98, None)]


def test_backward_goes_down_and_tracks_from_the_right():
    assert plan_from_frame({5, 10}, 10, -1, 10, 100) == [Stretch((6, 7, 8, 9), None, 10)]


def test_from_frame_needs_a_user_frame_and_something_to_do():
    with pytest.raises(PlanError, match="your labelled frames"):
        plan_from_frame({3}, 10, +1, 10, 100)
    with pytest.raises(PlanError, match="Nothing to propagate"):
        plan_from_frame({10, 11}, 10, +1, 10, 100)


def test_interval_fills_every_stretch_between_consecutive_user_frames():
    got = plan_interval({0, 4, 5, 9, 20}, 9, 0)  # ends swapped on purpose
    assert got == [Stretch((1, 2, 3), 0, 4), Stretch((6, 7, 8), 5, 9)]
    assert frame_count(got) == 6 and longest(got) == 3


def test_interval_ends_must_be_user_frames():
    with pytest.raises(PlanError, match="start and end"):
        plan_interval({0, 9}, 0, 8)
    with pytest.raises(PlanError, match="No frames to fill"):
        plan_interval({0, 1}, 0, 1)


def test_promote_redoes_the_open_frames_on_both_sides():
    anchors = {0, 10}
    open_frames = {1, 2, 3, 4, 6, 7, 8, 9, 15, 16}
    assert plan_promote(anchors, open_frames, 5) == [Stretch((1, 2, 3, 4), 0, 5), Stretch((6, 7, 8, 9), 5, 10)]


def test_promote_without_an_anchor_on_one_side_tracks_from_the_promoted_frame_only():
    assert plan_promote({0}, {1, 2, 4, 5}, 3) == [Stretch((1, 2), 0, 3), Stretch((4, 5), 3, None)]
    with pytest.raises(PlanError, match="No propagated frames"):
        plan_promote({0}, set(), 3)
```

- [ ] **Step 2: Run to verify failure**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_plan.py -q`
Expected: FAIL with `ModuleNotFoundError: No module named 'prolabeller.seed.plan'`.

- [ ] **Step 3: Implement** (`engine/src/prolabeller/seed/plan.py`)

```python
"""Which frames a propagation fills, and from which of the user's frames ("anchors").

Frames are grid indexes (t = index / fps). Anchors are the user's frames: they are never written.
Every frame between two anchors may be written (empty, not reviewed, or rejected), so a plan that
only ever lists non-anchor frames already obeys "never overwrite".
"""

from dataclasses import dataclass


class PlanError(ValueError):
    pass


@dataclass(frozen=True)
class Stretch:
    frames: tuple[int, ...]  # grid indexes to write, ascending
    left: int | None  # anchor tracked forward into the stretch
    right: int | None  # anchor tracked backward into the stretch


def plan_from_frame(anchors: set[int], start: int, direction: int, n: int, total: int) -> list[Stretch]:
    if start not in anchors:
        raise PlanError("Propagation starts from one of your labelled frames.")
    frames = []
    i = start + direction
    while len(frames) < n and 0 <= i < total and i not in anchors:
        frames.append(i)
        i += direction
    if not frames:
        raise PlanError("Nothing to propagate: the next frame is already one of yours.")
    if direction > 0:
        return [Stretch(tuple(frames), start, None)]
    return [Stretch(tuple(sorted(frames)), None, start)]


def plan_interval(anchors: set[int], first: int, last: int) -> list[Stretch]:
    first, last = min(first, last), max(first, last)
    if first not in anchors or last not in anchors:
        raise PlanError("The interval must start and end on your labelled frames.")
    inside = sorted(a for a in anchors if first <= a <= last)
    stretches = [Stretch(tuple(range(a + 1, b)), a, b) for a, b in zip(inside, inside[1:]) if b - a > 1]
    if not stretches:
        raise PlanError("No frames to fill between these two frames.")
    return stretches


def plan_promote(anchors: set[int], open_frames: set[int], index: int) -> list[Stretch]:
    stretches = []
    before = []
    i = index - 1
    while i in open_frames:
        before.append(i)
        i -= 1
    if before:
        stretches.append(Stretch(tuple(sorted(before)), i if i in anchors else None, index))
    after = []
    i = index + 1
    while i in open_frames:
        after.append(i)
        i += 1
    if after:
        stretches.append(Stretch(tuple(after), index, i if i in anchors else None))
    if not stretches:
        raise PlanError("No propagated frames next to this one to redo.")
    return stretches


def frame_count(stretches: list[Stretch]) -> int:
    return sum(len(s.frames) for s in stretches)


def longest(stretches: list[Stretch]) -> int:
    return max((len(s.frames) for s in stretches), default=0)
```

- [ ] **Step 4: Run tests**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_plan.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add engine/src/prolabeller/seed/plan.py engine/tests/test_plan.py
git commit -m "feat(engine): plan which frames a propagation fills (from frame, interval, promote)"
```

---

### Task 4: Suspicion rules and nearest-anchor merge

**Files:**
- Create: `engine/src/prolabeller/seed/review.py`
- Test: `engine/tests/test_review.py`

**Interfaces:**
- Produces:
  - constants `AREA_JUMP: float`, `MIN_CONFIDENCE: float`
  - `suspicion(tag: str, prev_area: int, area: int, confidence: float) -> str | None`
  - `nearer_side(index: int, left: int | None, right: int | None) -> str` (`"left"` / `"right"`)
  - `@dataclass class TagResult: mask: np.ndarray; confidence: float; reason: str | None`
  - `merge(index, left, right, fwd: dict[str, TagResult] | None, bwd: dict[str, TagResult] | None) -> dict[str, TagResult]`
  - `frame_reason(results: dict[str, TagResult]) -> str | None`

- [ ] **Step 1: Write the failing tests** (`engine/tests/test_review.py`)

```python
import numpy as np

from prolabeller.seed.review import AREA_JUMP, MIN_CONFIDENCE, TagResult, frame_reason, merge, nearer_side, suspicion


def test_a_steady_confident_mask_is_not_suspicious():
    assert suspicion("ICA", 1000, 1100, 0.99) is None


def test_disappearing_low_confidence_and_area_jumps_are_suspicious():
    assert suspicion("ICA", 1000, 0, 0.0) == "ICA disappeared"
    assert suspicion("ICA", 0, 0, 0.0) is None  # nothing before, nothing now
    assert "low confidence" in suspicion("ICA", 1000, 1000, MIN_CONFIDENCE - 0.01)
    assert "area" in suspicion("ICA", 1000, int(1000 * AREA_JUMP) + 1, 0.99)
    assert "area" in suspicion("ICA", 1000, int(1000 / AREA_JUMP) - 1, 0.99)


def test_nearer_side_prefers_left_on_a_tie_and_the_only_side_otherwise():
    assert nearer_side(5, 0, 10) == "left"
    assert nearer_side(6, 0, 10) == "right"
    assert nearer_side(6, None, 10) == "right"
    assert nearer_side(6, 0, None) == "left"


def _r(v, reason=None):
    return TagResult(np.full((2, 2), v), 0.9, reason)


def test_merge_takes_the_nearer_side_per_tag_and_the_only_side_when_one_is_missing():
    fwd = {"A": _r(True), "B": _r(True)}
    bwd = {"A": _r(False)}
    out = merge(8, 0, 10, fwd, bwd)
    assert not out["A"].mask.any()  # 8 is nearer to 10: backward result
    assert out["B"].mask.all()  # B only came from the left


def test_frame_reason_is_the_first_reason_in_tag_order():
    assert frame_reason({"B": _r(True, "B disappeared"), "A": _r(True, "A: area ×2.0")}) == "A: area ×2.0"
    assert frame_reason({"A": _r(True)}) is None
```

- [ ] **Step 2: Run to verify failure**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_review.py -q`
Expected: FAIL with `ModuleNotFoundError`.

- [ ] **Step 3: Implement** (`engine/src/prolabeller/seed/review.py`; constants as decided with the user at the Task 1 checkpoint on 2026-11-15)

```python
"""Which propagated frames are suspicious, and which side wins when a frame is reached from both sides."""

from dataclasses import dataclass

import numpy as np

AREA_JUMP = 1.5  # area grows or shrinks by this factor from one frame to the next → suspicious (Task 1, user OK)
MIN_CONFIDENCE = 0.9  # mean SAM probability inside the mask below this → suspicious (Task 1: present structures stayed ≥ 0.93)


def suspicion(tag: str, prev_area: int, area: int, confidence: float) -> str | None:
    if area == 0:
        return f"{tag} disappeared" if prev_area > 0 else None
    if confidence < MIN_CONFIDENCE:
        return f"{tag}: low confidence ({confidence:.2f})"
    if prev_area > 0:
        ratio = area / prev_area
        if ratio >= AREA_JUMP or ratio <= 1 / AREA_JUMP:
            return f"{tag}: area ×{ratio:.1f}"
    return None


def nearer_side(index: int, left: int | None, right: int | None) -> str:
    if right is None:
        return "left"
    if left is None:
        return "right"
    return "left" if index - left <= right - index else "right"


@dataclass
class TagResult:
    mask: np.ndarray
    confidence: float
    reason: str | None


def merge(index: int, left: int | None, right: int | None,
          fwd: dict[str, TagResult] | None, bwd: dict[str, TagResult] | None) -> dict[str, TagResult]:
    fwd, bwd = fwd or {}, bwd or {}
    out = {}
    for tag in sorted(set(fwd) | set(bwd)):
        a, b = fwd.get(tag), bwd.get(tag)
        if a is None or b is None:
            out[tag] = a or b
        else:
            out[tag] = a if nearer_side(index, left, right) == "left" else b
    return out


def frame_reason(results: dict[str, TagResult]) -> str | None:
    return next((results[t].reason for t in sorted(results) if results[t].reason), None)
```

- [ ] **Step 4: Run tests**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_review.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add engine/src/prolabeller/seed/review.py engine/tests/test_review.py
git commit -m "feat(engine): suspicious-frame rules and nearest-anchor merge for propagation"
```

---

### Task 5: SAM 2.1 video tracker (one model for seed + propagation)

**Files:**
- Modify: `engine/src/prolabeller/seed/sam.py`, `engine/src/prolabeller/seed/service.py`
- Test: `engine/tests/test_sam.py`, `engine/tests/test_seed_service.py`

**Interfaces:**
- Consumes: Task 1 findings (in-memory frames work; image predictor on the video model works).
- Produces:
  - `SamSeeder.track(frames: list[np.ndarray], start: int, masks: dict[str, np.ndarray], reverse: bool) -> Iterator[tuple[int, dict[str, tuple[np.ndarray, float]]]]` — yields `(local index, {tag: (bool mask, confidence)})` for every frame except `start`, in processing order.
  - `SamSeeder.release() -> None` (frees GPU memory).
  - `SeedService._ensure` calls `release()` on the model it drops.

- [ ] **Step 1: Write the failing tests**

Append to `engine/tests/test_sam.py`:

```python
def _moving_disc(n=8, step=6):
    frames, truth = [], []
    for k in range(n):
        img = np.zeros((256, 256, 3), np.uint8)
        cv2.circle(img, (80 + step * k, 128), 40, (255, 255, 255), -1)
        frames.append(img)
        truth.append(img[..., 0] > 0)
    return frames, truth


def _iou(a, b):
    return np.logical_and(a, b).sum() / np.logical_or(a, b).sum()


@needs_weights
def test_track_follows_a_moving_disc_forward_and_backward(seeder):
    frames, truth = _moving_disc()
    fwd = dict(seeder.track(frames, 0, {"D": truth[0]}, reverse=False))
    assert sorted(fwd) == list(range(1, 8))
    mask, conf = fwd[7]["D"]
    assert _iou(mask, truth[7]) > 0.8 and 0.0 <= conf <= 1.0
    bwd = dict(seeder.track(frames, 7, {"D": truth[7]}, reverse=True))
    assert sorted(bwd) == list(range(0, 7))
    assert _iou(bwd[0]["D"][0], truth[0]) > 0.8


@needs_weights
def test_seed_click_still_works_after_tracking(seeder):
    frames, truth = _moving_disc()
    list(seeder.track(frames, 0, {"D": truth[0]}, reverse=False))
    img, disk = _disk_scene()
    seeder.prepare("after-track", img)
    assert _iou(seeder.predict([[128, 128]], [1], None), disk) > 0.9
```

Append to `engine/tests/test_seed_service.py`:

```python
def test_a_dropped_model_is_released(made):
    service, seeders = made
    released = []
    service.prepare("k", IMG).result(5)
    seeders[0].release = lambda: released.append(True)
    service.configure("base_plus")
    service.prepare("k2", IMG).result(5)
    assert released == [True]
```

(`FakeSeeder` has no `release`; the test adds it on the instance. `_ensure` must call it only when present.)

- [ ] **Step 2: Run to verify failure**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_sam.py tests/test_seed_service.py -q`
Expected: FAIL — `AttributeError: 'SamSeeder' object has no attribute 'track'` (skipped if weights are missing: then the service test still fails with `released == []`).

- [ ] **Step 3: Implement in `sam.py`**

Change the imports and the model construction in `SamSeeder.__init__`:

```python
        import torch
        from sam2.build_sam import build_sam2_video_predictor
        from sam2.sam2_image_predictor import SAM2ImagePredictor

        self.device = device or pick_device()
        self.size = resolve_size(size, self.device, available_sizes(directory))
        ckpt, config = SIZES[self.size]
        self._torch = torch
        # One model for both tools: the video predictor is a SAM2Base, so the image predictor can wrap it
        # (checked in the M3 spike). Loading two copies would double the memory (large: ~0.9 GB each).
        self._video = build_sam2_video_predictor(config, str(Path(directory) / ckpt), device=self.device)
        self._predictor = SAM2ImagePredictor(self._video)
```

Add at module level (below `SIZES`):

```python
IMG_MEAN = (0.485, 0.456, 0.406)  # sam2.utils.misc.load_video_frames defaults
IMG_STD = (0.229, 0.224, 0.225)
OFFLOAD_AFTER = 60  # longer stretches keep their frames in normal memory, not on the GPU


def _frames_tensor(frames: list[np.ndarray], size: int):
    """The tensor sam2 builds from a JPEG folder, built from frames already in memory (decoded by PyAV)."""
    import torch
    from PIL import Image

    mean = torch.tensor(IMG_MEAN)[:, None, None]
    std = torch.tensor(IMG_STD)[:, None, None]
    out = torch.zeros(len(frames), 3, size, size)
    for n, rgb in enumerate(frames):
        img = np.asarray(Image.fromarray(rgb).resize((size, size))) / 255.0
        out[n] = (torch.from_numpy(img).permute(2, 0, 1) - mean) / std
    return out


@contextlib.contextmanager
def _frames_from_memory(images, height: int, width: int):
    """sam2's init_state only reads frames from disk: hand it ours instead (no JPEGs of patient video on disk)."""
    import sam2.sam2_video_predictor as svp

    original = svp.load_video_frames

    def load(**kw):
        return (images if kw["offload_video_to_cpu"] else images.to(kw["compute_device"])), height, width

    svp.load_video_frames = load
    try:
        yield
    finally:
        svp.load_video_frames = original
```

Add methods to `SamSeeder`:

```python
    def track(self, frames: list[np.ndarray], start: int, masks: dict[str, np.ndarray], reverse: bool):
        """Follow each tag's mask from frames[start] through the list (backward if ``reverse``).

        Yields (local index, {tag: (bool mask, confidence)}) for every frame but ``start``, in processing order.
        Confidence = mean SAM probability inside the mask (0 when the mask is empty).
        """
        torch = self._torch
        tags = sorted(masks)
        h, w = frames[0].shape[:2]
        images = _frames_tensor(frames, self._video.image_size)
        with torch.inference_mode(), self._context():
            with _frames_from_memory(images, h, w):
                state = self._video.init_state(video_path="<memory>", offload_video_to_cpu=len(frames) > OFFLOAD_AFTER)
            try:
                for k, tag in enumerate(tags):
                    self._video.add_new_mask(state, frame_idx=start, obj_id=k, mask=np.asarray(masks[tag], bool))
                for i, obj_ids, logits in self._video.propagate_in_video(state, start_frame_idx=start, reverse=reverse):
                    if i == start:
                        continue
                    out = {}
                    for j, oid in enumerate(obj_ids):
                        lg = logits[j, 0]
                        m = lg > 0
                        conf = float(torch.sigmoid(lg[m]).mean()) if bool(m.any()) else 0.0
                        out[tags[oid]] = (m.cpu().numpy(), conf)
                    yield i, out
            finally:
                self._video.reset_state(state)
                self._key = None  # tracking used the model: the next seed click must read its frame again

    def release(self) -> None:
        """Free the model's memory now (MPS/CUDA keep freed blocks cached otherwise)."""
        self._video = self._predictor = None
        import gc

        gc.collect()
        if self.device.startswith("mps"):
            self._torch.mps.empty_cache()
        elif self.device.startswith("cuda"):
            self._torch.cuda.empty_cache()
```

Update the module docstring's first line to: `"""SAM 2.1 (Meta) for single frames (seed tool) and for following structures across frames (propagation).`

- [ ] **Step 4: Release the dropped model in `service.py`** — the first block of `_ensure` becomes:

```python
    def _ensure(self):  # worker thread only
        with self._lock:
            if self._seeder is not None and self._built_for == self._size:
                return self._seeder
            size = self._size
            old, self._seeder, self._built_for = self._seeder, None, None  # drop the outdated model first
            self._loading, self._state, self._error = True, "loading", None
        if old is not None and hasattr(old, "release"):
            old.release()  # empty the MPS/CUDA cache before loading the next model (parked from M2)
```

The rest of `_ensure` (the `try: seeder = self._factory(size)` part) is unchanged.

- [ ] **Step 5: Run tests**

Run: `cd engine && PYTHONPATH=src uv run pytest -q`
Expected: PASS (all, including the M2 SAM tests now running on the video model).

- [ ] **Step 5b: Speed investigation (time-boxed: stop after about one hour of effort)**

Measured in Task 1 on the user's Apple M4 Pro, 1080p frames, `large` on MPS: 1 structure 0.95 s/frame, 5 structures 2.9 s/frame (cost grows with the number of objects); `base_plus` on MPS 2.7 s; `base_plus` on CPU 2.35 s (the GPU barely helps, so the bottleneck is probably not the model). Feeding frames resized to 1024 wide did NOT help and changed results: do not do that. sam2 also logs "Skipping the post-processing step" (fill_holes needs a CUDA extension).
Write a throwaway timing script in the session scratchpad (never in the repo; synthetic 1920x1080 frames with 5 discs, 30 frames) that calls `SamSeeder.track` and times the parts (e.g. `torch.profiler`, or timing `propagate_in_video` vs the per-object loop in `track`, CPU fallbacks under `PYTORCH_ENABLE_MPS_FALLBACK`, the upscale to video resolution, `.cpu()` copies). Apply a change only if it is small, keeps the test results (IoU of masks before/after > 0.99 on the synthetic frames) and gains ≥ 30 %. Report the numbers and what you tried in the report file either way.

- [ ] **Step 6: Commit**

```bash
git add engine/src/prolabeller/seed/sam.py engine/src/prolabeller/seed/service.py engine/tests/test_sam.py engine/tests/test_seed_service.py
git commit -m "feat(engine): SAM 2.1 video tracking from in-memory frames; one model for seed and propagation; free memory on model swap"
```

---

### Task 6: Running a propagation plan (no torch)

**Files:**
- Create: `engine/src/prolabeller/seed/propagate.py`
- Test: `engine/tests/test_propagate.py`

**Interfaces:**
- Consumes: `Stretch` (Task 3), `TagResult`, `suspicion`, `merge`, `frame_reason`, `nearer_side` (Task 4), `polygons_to_mask`, `mask_to_polygons` (Task 2 / M2), a tracker with `track(...)` (Task 5).
- Produces:
  - `class Cancelled(Exception)`
  - `@dataclass class FrameResult: index: int; polygons: dict[str, list[list[dict]]]; reason: str | None; source: int`
  - `run(tracker, frame_at: Callable[[int], np.ndarray], stretches: list[Stretch], anchor_regions: dict[int, list[dict]], tags: set[str], detail: int, video_size: tuple[int, int], progress: Callable[[int, int], None], should_stop: Callable[[], bool]) -> list[FrameResult]` (raises `Cancelled`)

- [ ] **Step 1: Write the failing tests** (`engine/tests/test_propagate.py`)

```python
import numpy as np
import pytest

from conftest import polygon
from prolabeller.seed.plan import Stretch
from prolabeller.seed.propagate import Cancelled, run

H, W = 40, 60  # decoded frame; the video is 120x80 (scale 0.5)
VIDEO = (120, 80)


class FakeTracker:
    """Forward: the start mask unchanged. Backward: empty, to tell the sides apart."""

    def __init__(self):
        self.calls = []

    def track(self, frames, start, masks, reverse):
        self.calls.append((len(frames), start, sorted(masks), reverse))
        order = range(start - 1, -1, -1) if reverse else range(start + 1, len(frames))
        for i in order:
            yield i, {t: (m if not reverse else np.zeros_like(m), 0.99) for t, m in masks.items()}


def frame_at(index):
    return np.zeros((H, W, 3), np.uint8)


def anchors():
    a = [polygon("FD", 20, 20, 40, 30, "a1"), polygon("ICA", 70, 10, 30, 30, "a2")]
    return {0: a, 4: [polygon("FD", 20, 20, 40, 30, "b1")]}


def test_two_sided_stretch_takes_the_nearer_anchor_per_frame():
    tr = FakeTracker()
    res = run(tr, frame_at, [Stretch((1, 2, 3), 0, 4)], anchors(), {"FD", "ICA"}, 30, VIDEO, lambda d, t: None, lambda: False)
    assert [r.index for r in res] == [1, 2, 3]
    # FD is on both anchors: each side follows it only to the middle; ICA only on the left: whole stretch
    assert tr.calls == [(3, 0, ["FD"], False), (5, 0, ["ICA"], False), (2, 1, ["FD"], True)]
    by = {r.index: r for r in res}
    assert set(by[1].polygons) == {"FD", "ICA"} and by[1].source == 0
    assert "FD" not in by[3].polygons and by[3].reason == "FD disappeared" and by[3].source == 4  # backward: empty
    assert "ICA" in by[3].polygons  # ICA only exists on the left anchor


def test_only_ticked_tags_are_tracked_and_polygons_are_in_video_pixels():
    tr = FakeTracker()
    res = run(tr, frame_at, [Stretch((1,), 0, None)], anchors(), {"ICA"}, 30, VIDEO, lambda d, t: None, lambda: False)
    assert tr.calls == [(2, 0, ["ICA"], False)]
    xs = [p["x"] for p in res[0].polygons["ICA"][0]]
    assert min(xs) >= 60 and max(xs) <= 105  # the ICA square sits at x 70..100 in video pixels


def test_progress_counts_tracked_frames_and_stop_cancels():
    seen = []
    run(FakeTracker(), frame_at, [Stretch((1, 2, 3), 0, 4)], anchors(), {"FD"}, 30, VIDEO,
        lambda d, t: seen.append((d, t)), lambda: False)
    assert seen[-1] == (3, 3)  # FD on both anchors: 2 frames forward (to the middle) + 1 backward
    with pytest.raises(Cancelled):
        run(FakeTracker(), frame_at, [Stretch((1, 2, 3), 0, 4)], anchors(), {"FD"}, 30, VIDEO,
            lambda d, t: None, lambda: True)
```

- [ ] **Step 2: Run to verify failure**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_propagate.py -q`
Expected: FAIL with `ModuleNotFoundError`.

- [ ] **Step 3: Implement** (`engine/src/prolabeller/seed/propagate.py`)

```python
"""Run a propagation plan: decode each stretch, track from its anchors, merge the two sides, make polygons.

No PyTorch here: the tracker (SamSeeder in production, a fake in tests) does the model work.
Nothing is written to the project: the caller decides what to apply.
"""

from collections.abc import Callable
from dataclasses import dataclass

import numpy as np

from .masks import mask_to_polygons, polygons_to_mask
from .plan import Stretch
from .review import TagResult, frame_reason, merge, nearer_side, suspicion


class Cancelled(Exception):
    pass


@dataclass
class FrameResult:
    index: int
    polygons: dict[str, list[list[dict]]]  # tag -> polygons in video pixels (tags with nothing left are absent)
    reason: str | None  # why the frame is suspicious, or None
    source: int  # the anchor this frame's result came from


def anchor_masks(regions: list[dict], tags: set[str], shape: tuple[int, int], scale: tuple[float, float]) -> dict:
    by_tag: dict[str, list[list[dict]]] = {}
    for r in regions:
        if r["tags"] and r["tags"][0] in tags and len(r.get("points", [])) >= 3:
            by_tag.setdefault(r["tags"][0], []).append(r["points"])
    return {t: polygons_to_mask(polys, shape, scale) for t, polys in by_tag.items()}


def _tags_of(regions: list[dict], tags: set[str]) -> set[str]:
    return {r["tags"][0] for r in regions if r.get("tags") and r["tags"][0] in tags and len(r.get("points", [])) >= 3}


def _jobs(s: Stretch, anchor_regions: dict[int, list[dict]], tags: set[str]) -> list[tuple]:
    """(side, first, last, tags, reverse) over positions of the stretch's index list (anchors included).

    Every frame takes the result of the nearer anchor, so a tag both anchors have is followed only up to the
    middle from each side (half the work). A tag only one anchor has is followed across the whole stretch.
    """
    n = len(s.frames) + (s.left is not None) + (s.right is not None)
    mid = (n - 1) // 2  # positions up to here are nearer the left anchor (ties go left)
    lt = _tags_of(anchor_regions[s.left], tags) if s.left is not None else set()
    rt = _tags_of(anchor_regions[s.right], tags) if s.right is not None else set()
    jobs = []
    for side, mine, other, reverse in (("fwd", lt, rt, False), ("bwd", rt, lt, True)):
        half = (0, mid) if side == "fwd" else (mid + 1, n - 1)
        for group, (first, last) in ((mine & other, half), (mine - other, (0, n - 1))):
            if group and last > first:
                jobs.append((side, first, last, frozenset(group), reverse))
    return jobs


def run(tracker, frame_at: Callable[[int], np.ndarray], stretches: list[Stretch], anchor_regions: dict[int, list[dict]],
        tags: set[str], detail: int, video_size: tuple[int, int],
        progress: Callable[[int, int], None], should_stop: Callable[[], bool]) -> list[FrameResult]:
    plans = [(s, _jobs(s, anchor_regions, tags)) for s in stretches]
    total = sum(last - first for _, jobs in plans for _, first, last, _, _ in jobs)
    done = 0
    progress(0, total)
    results = []
    for s, jobs in plans:
        indexes = ([s.left] if s.left is not None else []) + list(s.frames) + ([s.right] if s.right is not None else [])
        frames = [frame_at(i) for i in indexes]  # ascending: sequential decoding
        h, w = frames[0].shape[:2]
        scale = (w / video_size[0], h / video_size[1])
        sides: dict[str, dict[int, dict[str, TagResult]]] = {"fwd": {}, "bwd": {}}
        for side, first, last, group, reverse in jobs:
            anchor = s.left if side == "fwd" else s.right
            masks = anchor_masks(anchor_regions[anchor], set(group), (h, w), scale)
            sub = frames[first:last + 1]
            prev = {t: int(m.sum()) for t, m in masks.items()}
            for local, out in tracker.track(sub, len(sub) - 1 if reverse else 0, masks, reverse):
                if should_stop():
                    raise Cancelled()
                got = sides[side].setdefault(first + local, {})
                for tag, (m, conf) in out.items():
                    area = int(m.sum())
                    got[tag] = TagResult(m, conf, suspicion(tag, prev[tag], area, conf))
                    prev[tag] = area
                done += 1
                progress(done, total)
        offset = 1 if s.left is not None else 0
        for k, i in enumerate(s.frames):
            merged = merge(i, s.left, s.right, sides["fwd"].get(k + offset), sides["bwd"].get(k + offset))
            polygons = {t: p for t, r in merged.items() if (p := mask_to_polygons(r.mask, detail, video_size))}
            side = nearer_side(i, s.left, s.right)
            results.append(FrameResult(i, polygons, frame_reason(merged), s.left if side == "left" else s.right))
    return results
```

- [ ] **Step 4: Run tests**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_propagate.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add engine/src/prolabeller/seed/propagate.py engine/tests/test_propagate.py
git commit -m "feat(engine): run a propagation plan (decode, track both sides, merge, polygons, suspicion)"
```

---

### Task 7: Propagation on the SAM worker (progress, cancel, retry)

**Files:**
- Modify: `engine/src/prolabeller/seed/service.py`
- Test: `engine/tests/test_seed_service.py`

**Interfaces:**
- Produces on `SeedService`:
  - `propagate(work: Callable[[object, Callable[[int, int], None], Callable[[], bool]], dict]) -> Future` — runs `work(seeder, progress, should_stop)` on the worker after loading the model.
  - `propagation_progress() -> dict` → `{"done": int, "total": int, "running": bool}`
  - `cancel_propagation() -> None`
  - `retry() -> dict` → clears a load error (`state` back to `idle`), returns `status()`.

- [ ] **Step 1: Write the failing tests** (append to `test_seed_service.py`)

```python
def test_propagate_runs_work_with_the_model_and_reports_progress(made):
    service, seeders = made
    seen = {}

    def work(seeder, progress, should_stop):
        progress(3, 10)
        seen["progress"] = service.propagation_progress()
        return {"size": seeder.size, "stop": should_stop()}

    assert service.propagate(work).result(5) == {"size": "large", "stop": False}
    assert seen["progress"] == {"done": 3, "total": 10, "running": True}
    assert service.propagation_progress()["running"] is False


def test_cancel_is_seen_by_the_work(made):
    service, _ = made
    started, release = threading.Event(), threading.Event()

    def work(seeder, progress, should_stop):
        started.set()
        release.wait(5)
        return {"stop": should_stop()}

    f = service.propagate(work)
    started.wait(5)
    service.cancel_propagation()
    release.set()
    assert f.result(5) == {"stop": True}


def test_retry_clears_a_load_error(tmp_path):
    (tmp_path / "sam2.1_hiera_large.pt").write_bytes(b"x")

    def broken(size):
        raise SeedError("bad weights")

    service = SeedService(tmp_path, broken)
    with pytest.raises(SeedError):
        service.prepare("k", IMG).result(5)
    assert service.status()["state"] == "error"
    assert service.retry()["state"] == "idle" and service.status()["error"] is None
    service.shutdown()
```

- [ ] **Step 2: Run to verify failure**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_seed_service.py -q`
Expected: FAIL with `AttributeError: 'SeedService' object has no attribute 'propagate'`.

- [ ] **Step 3: Implement** — in `SeedService.__init__` add:

```python
        self._job = {"done": 0, "total": 0, "running": False}  # progress of the propagation on the worker
        self._stop = False
```

and add the methods:

```python
    def propagate(self, work) -> Future:
        """Run ``work(seeder, progress, should_stop)`` on the SAM worker, after the model is loaded."""
        with self._lock:
            self._job = {"done": 0, "total": 0, "running": True}
            self._stop = False

        def progress(done: int, total: int) -> None:
            with self._lock:
                self._job.update(done=done, total=total)

        def job():
            try:
                return work(self._ensure(), progress, lambda: self._stop)
            finally:
                with self._lock:
                    self._job["running"] = False

        return self._executor.submit(job)

    def propagation_progress(self) -> dict:
        with self._lock:
            return dict(self._job)

    def cancel_propagation(self) -> None:
        self._stop = True

    def retry(self) -> dict:
        """Forget a failed load, so the UI enables SAM again and the next use tries to load."""
        with self._lock:
            if self._state == "error":
                self._state, self._error = "idle", None
        return self.status()
```

- [ ] **Step 4: Run tests**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_seed_service.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add engine/src/prolabeller/seed/service.py engine/tests/test_seed_service.py
git commit -m "feat(engine): propagation jobs on the SAM worker (progress, cancel); retry after a SAM load error"
```

---

### Task 8: Sidecar review state + export exclusion

**Files:**
- Modify: `engine/src/prolabeller/sidecar.py`, `engine/src/prolabeller/vott/export.py`
- Test: `engine/tests/test_sidecar.py`, `engine/tests/test_export.py`

**Interfaces:**
- Produces on `Sidecar`:
  - new top-level keys: `"propagation": {frame_id: {"run", "from", "state", "suspicious", "model", "device", ...}}`, `"runs": {run_id: {...}}`, `"export_unreviewed": True`
  - `REVIEW_STATES = ("todo", "accepted", "corrected", "rejected")` (module constant)
  - `review(frame_id) -> dict | None`, `set_review(frame_id, info: dict | None) -> None`, `set_review_state(frame_id, state, annotator, ms=0) -> None`, `add_run(run_id, info) -> None`, `unreviewed() -> set[str]` (frame ids in state `todo`)
  - `record_frame` copies `provenance[rid]["propagation"]` into the region entry (like `seed`).
- Produces in export: `tagged_metadata(project, exclude=frozenset())`, `export_vott_json(..., exclude: frozenset[str] | set[str] = frozenset())`.

- [ ] **Step 1: Write the failing tests**

Append to `engine/tests/test_sidecar.py`:

```python
from prolabeller.sidecar import Sidecar


def test_review_state_round_trip(tmp_path):
    sc = Sidecar.load(tmp_path, "P")
    assert sc.review("f1") is None and sc.data["export_unreviewed"] is True
    sc.set_review("f1", {"run": "r1", "from": "f0", "state": "todo", "suspicious": None})
    sc.set_review("f2", {"run": "r1", "from": "f0", "state": "todo", "suspicious": "ICA disappeared"})
    sc.set_review_state("f1", "accepted", "MM", ms=1200)
    sc.add_run("r1", {"frames": 2})
    sc.save()
    again = Sidecar.load(tmp_path, "P")
    assert again.review("f1")["state"] == "accepted" and again.review("f1")["reviewed_by"] == "MM"
    assert again.review("f1")["review_ms"] == 1200
    assert again.unreviewed() == {"f2"} and again.data["runs"]["r1"]["frames"] == 2
    again.set_review("f2", None)
    assert again.review("f2") is None


def test_propagated_regions_keep_their_origin(tmp_path):
    sc = Sidecar.load(tmp_path, "P")
    region = {"id": "x1", "type": "POLYGON", "tags": ["FD"], "points": [{"x": 0, "y": 0}] * 3}
    sc.record_frame("f1", old=[], new=[region], annotator="MM",
                    provenance={"x1": {"tool": "propagated", "propagation": {"run": "r1", "from": "f0"}}})
    entry = sc.data["regions"]["x1"]
    assert entry["tool"] == "propagated" and entry["propagation"] == {"run": "r1", "from": "f0"}
```

Append to `engine/tests/test_export.py`:

```python
def test_excluded_frames_are_not_exported(vott_project):
    from prolabeller.vott.export import tagged_metadata
    from prolabeller.vott.project import load_project

    p = load_project(vott_project)
    all_ids = [m["asset"]["id"] for m in tagged_metadata(p)]
    assert len(all_ids) == 2
    kept = [m["asset"]["id"] for m in tagged_metadata(p, exclude={all_ids[0]})]
    assert kept == all_ids[1:]
```

- [ ] **Step 2: Run to verify failure**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_sidecar.py tests/test_export.py -q`
Expected: FAIL (`AttributeError: 'Sidecar' object has no attribute 'review'`, `TypeError: ... unexpected keyword argument 'exclude'`).

- [ ] **Step 3: Implement in `sidecar.py`**

In `Sidecar.load`, extend `base`:

```python
        base = {"format": SIDECAR_FORMAT, "approach": None, "master": None, "annotators": [],
                "regions": {}, "frames": {}, "propagation": {}, "runs": {}, "export_unreviewed": True}
```

In `record_frame`, after `if info.get("seed"): entry["seed"] = info["seed"]` add:

```python
                if info.get("propagation"):
                    entry["propagation"] = info["propagation"]
```

Add below `SIDECAR_SUFFIX`:

```python
REVIEW_STATES = ("todo", "accepted", "corrected", "rejected")
```

Add the methods (new section `# --- propagation (M3) ---`):

```python
    def review(self, frame_id: str) -> dict | None:
        return self.data["propagation"].get(frame_id)

    def set_review(self, frame_id: str, info: dict | None) -> None:
        if info is None:
            self.data["propagation"].pop(frame_id, None)
        else:
            self.data["propagation"][frame_id] = info

    def set_review_state(self, frame_id: str, state: str, annotator: str, ms: int = 0) -> None:
        if state not in REVIEW_STATES:
            raise ValueError(f"unknown review state {state!r}")
        info = self.data["propagation"][frame_id]
        info["state"] = state
        if state != "todo":
            info["reviewed_by"] = annotator
            info["reviewed"] = _now()
        info["review_ms"] = info.get("review_ms", 0) + int(ms)

    def add_run(self, run_id: str, info: dict) -> None:
        self.data["runs"][run_id] = {**info, "created": _now()}

    def unreviewed(self) -> set[str]:
        return {fid for fid, info in self.data["propagation"].items() if info["state"] == "todo"}
```

- [ ] **Step 4: Implement in `export.py`** — `tagged_metadata(project: VottProject, exclude: frozenset[str] | set[str] = frozenset())`, and inside the loop, after the state check:

```python
        if asset["id"] in exclude:  # e.g. propagated frames not reviewed, with "save reviewed only"
            continue
```

`export_vott_json` gets a keyword `exclude: frozenset[str] | set[str] = frozenset()` (after `reader_factory`) and calls `tagged_metadata(project, exclude)`.

- [ ] **Step 5: Run tests**

Run: `cd engine && PYTHONPATH=src uv run pytest -q`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add engine/src/prolabeller/sidecar.py engine/src/prolabeller/vott/export.py engine/tests/test_sidecar.py engine/tests/test_export.py
git commit -m "feat(engine): review state of propagated frames in the sidecar; export can leave frames out"
```

---

### Task 9: RPC — plan and run a propagation

**Files:**
- Modify: `engine/src/prolabeller/rpc.py`
- Test: `engine/tests/test_rpc_propagate.py` (create)

**Interfaces:**
- Consumes: Tasks 3, 6, 7, 8.
- Produces (RPC methods on `Session`, added to `METHODS`):
  - `propagate_plan(video_id, mode, t=None, direction=1, n=10, t_start=None, t_end=None) -> {"frames": int, "longest": int, "tags": [str], "stretches": [[t_first, t_last], ...]}`; `mode` ∈ `"frame" | "interval" | "promote"`.
  - `propagate_start(video_id, mode, tags, detail=30, **same plan args) -> Future` → `{"run_id": str, "frames": int, "suspicious": int, "ms": int}` or `{"cancelled": True}`.
  - `propagate_progress() -> {"done", "total", "running"}`, `propagate_cancel() -> {"ok": True}`, `seed_retry() -> seed status`.
  - Helpers: `_fps_index(t) -> int`, `_grid_t(index) -> float`, `_frame_id(video_id, index) -> str`, `_anchors(video_id) -> dict[int, list[dict]]`, `_open_frames(video_id) -> set[int]`, `_total(video_id) -> int`, `_stretches(video_id, mode, ...) -> tuple[list[Stretch], dict[int, list[dict]], int | None]`.
  - `_frame_info` adds `"review": sidecar.review(frame_id)`.

- [ ] **Step 1: Write the failing tests** (`engine/tests/test_rpc_propagate.py`)

```python
"""Propagation RPCs with a fake tracker: no SAM, synthetic video (conftest gray_video, 30 fps, 4 s, 320x240)."""

from concurrent.futures import Future

import numpy as np
import pytest

from conftest import build_vott_project, polygon
from prolabeller.rpc import Session, handle


class FakeTracker:
    size, device = "large", "mps"

    def track(self, frames, start, masks, reverse):
        order = range(start - 1, -1, -1) if reverse else range(start + 1, len(frames))
        for i in order:
            yield i, {t: (m, 0.99) for t, m in masks.items()}


class FakeService:
    def __init__(self):
        self.job = {"done": 0, "total": 0, "running": False}
        self.stopped = False

    def status(self):
        return {"available": True, "sizes": ["large"], "size": "auto", "device": None, "state": "idle", "error": None}

    def propagate(self, work):
        f = Future()
        f.set_result(work(FakeTracker(), lambda d, t: self.job.update(done=d, total=t), lambda: self.stopped))
        return f

    def propagation_progress(self):
        return dict(self.job)

    def cancel_propagation(self):
        self.stopped = True

    def retry(self):
        return self.status()

    def shutdown(self):
        pass


@pytest.fixture
def session(tmp_path, gray_video):
    s = Session()
    s.seed = FakeService()
    s.open_project(str(build_vott_project(tmp_path / "p", gray_video)))
    vid = s.project.videos()[0]["id"]
    # user frames at index 0 (t 0) and 6 (t 0.4), both with an FD square
    s.set_frame_regions(vid, 0.0, [polygon("FD", 100, 80, 60, 50, "u0")], annotator="MM")
    s.set_frame_regions(vid, 0.4, [polygon("FD", 100, 80, 60, 50, "u6"), polygon("ICA", 10, 10, 40, 40, "u6b")], annotator="MM")
    return s


def vid(s):
    return s.project.videos()[0]["id"]


def call(s, method, **params):
    r = handle(s, {"id": 1, "method": method, "params": params})
    r = r.result(5) if isinstance(r, Future) else r
    assert "error" not in r, r
    return r["result"]


def test_plan_from_frame_lists_frames_and_tags(session):
    p = call(session, "propagate_plan", video_id=vid(session), mode="frame", t=0.0, direction=1, n=3)
    assert p["frames"] == 3 and p["longest"] == 3 and p["tags"] == ["FD"]
    assert p["stretches"] == [[pytest.approx(1 / 15), pytest.approx(3 / 15)]]


def test_plan_interval_uses_tags_of_both_ends(session):
    p = call(session, "propagate_plan", video_id=vid(session), mode="interval", t_start=0.0, t_end=0.4)
    assert p["frames"] == 5 and p["tags"] == ["FD", "ICA"]


def test_plan_error_is_a_user_message(session):
    r = handle(session, {"id": 1, "method": "propagate_plan",
                         "params": {"video_id": vid(session), "mode": "frame", "t": 0.2, "direction": 1, "n": 3}})
    assert "labelled frames" in r["error"]["message"]


def test_start_runs_and_keeps_the_result_without_writing(session):
    r = call(session, "propagate_start", video_id=vid(session), mode="interval", t_start=0.0, t_end=0.4, tags=["FD"])
    assert r["frames"] == 5 and r["suspicious"] == 0 and len(r["run_id"]) == 10
    assert session.seed.job["done"] == session.seed.job["total"] > 0
    frames = session.summary()["frames"][vid(session)]
    assert all(f["review"] is None for f in frames)  # nothing applied yet


def test_cancel_reports_cancelled(session):
    session.seed.stopped = True
    r = call(session, "propagate_start", video_id=vid(session), mode="frame", t=0.0, direction=1, n=3, tags=["FD"])
    assert r == {"cancelled": True}
```

- [ ] **Step 2: Run to verify failure**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_rpc_propagate.py -q`
Expected: FAIL (`unknown method 'propagate_plan'`).

- [ ] **Step 3: Implement in `rpc.py`**

Imports (add):

```python
import copy
import time

from .seed.plan import PlanError, Stretch, frame_count, longest, plan_from_frame, plan_interval, plan_promote
from .seed.propagate import Cancelled, run as run_propagation
from .video.frames import grid
from .vott.edit import make_region, new_region_id
```

In `Session.__init__` add:

```python
        self._pending: dict[str, dict] = {}  # run id -> computed propagation, not applied yet
        self._undo: dict[str, tuple[str, list]] = {}  # run id -> (video id, frames as they were before applying)
```

and reset both in `_set_project` (`self._pending, self._undo = {}, {}`).

`_frame_info` becomes:

```python
    def _frame_info(self, frame: dict) -> dict:
        return {"id": frame["id"], "timestamp": frame["timestamp"], "state": frame["state"],
                "regions": self.project.regions(frame["id"]), "review": self.sidecar.review(frame["id"])}
```

Helpers (new section `# --- propagation (M3) ---`):

```python
    def _fps_index(self, t: float) -> int:
        return round(float(t) * self.project.fps)

    def _grid_t(self, index: int) -> float:
        return snap_timestamp(index / self.project.fps, self.project.fps)

    def _frame_id(self, video_id: str, index: int) -> str:
        p = self.project
        return make_frame_asset(p.data["assets"][video_id], self._grid_t(index), p.fps)["id"]

    def _total(self, video_id: str) -> int:
        if video_id not in self.durations:
            self.durations[video_id] = probe(self.video_paths[video_id]).duration
        return len(grid(self.durations[video_id], self.project.fps))

    def _anchors(self, video_id: str) -> dict[int, list[dict]]:
        """The user's frames: with regions, and not propagated (or propagated and then accepted/corrected)."""
        out = {}
        for f in self.project.frames(video_id):
            regions = self.project.regions(f["id"])
            review = self.sidecar.review(f["id"])
            if regions and (review is None or review["state"] in ("accepted", "corrected")):
                out[self._fps_index(f["timestamp"])] = regions
        return out

    def _open_frames(self, video_id: str) -> set[int]:
        return {self._fps_index(f["timestamp"]) for f in self.project.frames(video_id)
                if (r := self.sidecar.review(f["id"])) and r["state"] in ("todo", "rejected")}

    def _stretches(self, video_id: str, mode: str, t=None, direction: int = 1, n: int = 10, t_start=None, t_end=None):
        p = self._require_project()
        if video_id not in p.data["assets"]:
            raise RpcError(f"unknown video {video_id}")
        anchors = self._anchors(video_id)
        promoted = None
        if mode == "frame":
            stretches = plan_from_frame(set(anchors), self._fps_index(t), 1 if direction > 0 else -1,
                                        max(1, min(int(n), 100)), self._total(video_id))
        elif mode == "interval":
            stretches = plan_interval(set(anchors), self._fps_index(t_start), self._fps_index(t_end))
        elif mode == "promote":
            promoted = self._fps_index(t)
            regions = p.regions(self._frame_id(video_id, promoted)) if self._frame_id(video_id, promoted) in p.data["assets"] else []
            if not regions:
                raise PlanError("Promote needs at least one region on this frame.")
            anchors[promoted] = regions
            stretches = plan_promote(set(anchors), self._open_frames(video_id) - {promoted}, promoted)
        else:
            raise RpcError(f"unknown propagation mode {mode!r}")
        return stretches, anchors, promoted

    @staticmethod
    def _used_anchors(stretches: list[Stretch]) -> set[int]:
        return {a for s in stretches for a in (s.left, s.right) if a is not None}
```

RPC methods:

```python
    def propagate_plan(self, video_id: str, mode: str, **kw) -> dict:
        stretches, anchors, _ = self._stretches(video_id, mode, **kw)
        tags = sorted({r["tags"][0] for a in self._used_anchors(stretches) for r in anchors[a] if r.get("tags")})
        return {"frames": frame_count(stretches), "longest": longest(stretches), "tags": tags,
                "stretches": [[self._grid_t(s.frames[0]), self._grid_t(s.frames[-1])] for s in stretches]}

    def propagate_start(self, video_id: str, mode: str, tags: list[str], detail: int = 30, **kw) -> Future:
        stretches, anchors, promoted = self._stretches(video_id, mode, **kw)
        used = {a: anchors[a] for a in self._used_anchors(stretches)}
        path = self.video_paths[video_id]
        if not path.is_file():
            raise RpcError(f"video file not found: {path}")
        size = self.project.data["assets"][video_id]["size"]
        video_size = (size["width"], size["height"])
        fps = self.project.fps

        def work(tracker, progress, should_stop):
            t0 = time.perf_counter()
            reader = FrameReader(path)  # the worker's own reader: FrameReader is not thread-safe
            try:
                frames = run_propagation(tracker, lambda i: reader.frame_at(snap_timestamp(i / fps, fps)), stretches,
                                         used, set(tags), int(detail), video_size, progress, should_stop)
            except Cancelled:
                return {"cancelled": True}
            finally:
                reader.close()
            run_id = new_region_id()
            ms = round((time.perf_counter() - t0) * 1000)
            self._pending[run_id] = {"video_id": video_id, "frames": frames, "mode": mode, "tags": sorted(tags),
                                     "promoted": promoted, "model": tracker.size, "device": tracker.device, "ms": ms}
            return {"run_id": run_id, "frames": len(frames), "suspicious": sum(1 for f in frames if f.reason), "ms": ms}

        return self.seed.propagate(work)

    def propagate_progress(self) -> dict:
        return self.seed.propagation_progress()

    def propagate_cancel(self) -> dict:
        self.seed.cancel_propagation()
        return {"ok": True}

    def seed_retry(self) -> dict:
        return self.seed.retry()
```

Add `"propagate_plan", "propagate_start", "propagate_progress", "propagate_cancel", "seed_retry"` to `METHODS`, and `PlanError` needs no change in `_USER_ERRORS` (it is a `ValueError`).

Update the module docstring line about slow methods: `Slow methods (seed_prepare, seed_sam, propagate_start) reply later, possibly after newer requests: match replies by id.`

- [ ] **Step 4: Run tests**

Run: `cd engine && PYTHONPATH=src uv run pytest -q`
Expected: PASS (existing RPC tests unaffected: `_frame_info` only gained a key).

- [ ] **Step 5: Commit**

```bash
git add engine/src/prolabeller/rpc.py engine/tests/test_rpc_propagate.py
git commit -m "feat(engine): RPC to plan, run, follow and cancel a propagation; seed_retry"
```

---

### Task 10: RPC — apply, undo, review, "corrected", export option

**Files:**
- Modify: `engine/src/prolabeller/rpc.py`
- Test: `engine/tests/test_rpc_propagate.py`

**Interfaces:**
- Produces:
  - `propagate_apply(run_id, annotator="") -> {"summary": ProjectSummary, "written": int}`
  - `propagate_undo(run_id, annotator="") -> {"summary": ProjectSummary, "removed": int}`
  - `set_review_state(video_id, t, state, annotator="", regions=None, stats=None) -> {"frame": FrameInfo, "video_state": int}`
  - `set_frame_regions` marks a propagated frame `corrected` when its regions change.
  - `export(include_unreviewed: bool | None = None) -> {..., "excluded": int}` (None = the project's remembered choice; a bool is remembered in the sidecar).
  - internal `_write_frame(video_id, t, regions, annotator, provenance, stats) -> tuple[str, list[dict]]` (frame id, old regions).

- [ ] **Step 1: Write the failing tests** (append to `test_rpc_propagate.py`)

```python
def started(s, **kw):
    params = {"video_id": vid(s), "mode": "interval", "t_start": 0.0, "t_end": 0.4, "tags": ["FD"], **kw}
    return call(s, "propagate_start", **params)["run_id"]


def frames_by_index(s):
    return {round(f["timestamp"] * 15): f for f in s.summary()["frames"][vid(s)]}


def test_apply_writes_vott_polygons_marked_todo(session):
    r = call(session, "propagate_apply", run_id=started(session), annotator="MM")
    assert r["written"] == 5
    fr = frames_by_index(session)
    for i in range(1, 6):
        assert fr[i]["review"]["state"] == "todo" and fr[i]["regions"][0]["type"] == "POLYGON"
        assert fr[i]["regions"][0]["tags"] == ["FD"]
    assert fr[0]["review"] is None and fr[6]["review"] is None  # user frames untouched
    rid = fr[3]["regions"][0]["id"]
    assert session.sidecar.data["regions"][rid]["tool"] == "propagated"


def test_a_user_frame_drawn_meanwhile_is_never_overwritten(session):
    run_id = started(session)
    session.set_frame_regions(vid(session), 0.2, [polygon("FD", 1, 1, 5, 5, "mine")], annotator="MM")  # index 3
    call(session, "propagate_apply", run_id=run_id)
    assert frames_by_index(session)[3]["regions"][0]["id"] == "mine"


def test_editing_a_propagated_frame_marks_it_corrected(session):
    call(session, "propagate_apply", run_id=started(session))
    session.set_frame_regions(vid(session), 0.2, [polygon("FD", 1, 1, 5, 5, "fix")], annotator="MM")
    assert frames_by_index(session)[3]["review"]["state"] == "corrected"


def test_accept_reject_and_restore(session):
    call(session, "propagate_apply", run_id=started(session))
    call(session, "set_review_state", video_id=vid(session), t=1 / 15, state="accepted", annotator="MM")
    before = frames_by_index(session)[2]["regions"]
    call(session, "set_review_state", video_id=vid(session), t=2 / 15, state="rejected", annotator="MM")
    fr = frames_by_index(session)
    assert fr[1]["review"]["state"] == "accepted" and fr[2]["review"]["state"] == "rejected" and fr[2]["regions"] == []
    call(session, "set_review_state", video_id=vid(session), t=2 / 15, state="todo", regions=before)
    assert frames_by_index(session)[2]["regions"] == before


def test_accepted_frames_become_anchors(session):
    call(session, "propagate_apply", run_id=started(session))
    call(session, "set_review_state", video_id=vid(session), t=3 / 15, state="accepted")
    p = call(session, "propagate_plan", video_id=vid(session), mode="interval", t_start=0.0, t_end=0.4)
    assert p["frames"] == 4  # 1-2 and 4-5: frame 3 is now one of the user's


def test_rejected_frames_are_filled_again_by_a_new_propagation(session):
    call(session, "propagate_apply", run_id=started(session))
    call(session, "set_review_state", video_id=vid(session), t=2 / 15, state="rejected")
    call(session, "propagate_apply", run_id=started(session))
    assert frames_by_index(session)[2]["review"]["state"] == "todo" and frames_by_index(session)[2]["regions"]


def test_undo_removes_only_frames_not_reviewed_since(session):
    run_id = started(session)
    call(session, "propagate_apply", run_id=run_id)
    call(session, "set_review_state", video_id=vid(session), t=1 / 15, state="accepted")
    r = call(session, "propagate_undo", run_id=run_id)
    assert r["removed"] == 4
    fr = frames_by_index(session)
    assert fr[1]["review"]["state"] == "accepted" and fr[1]["regions"]
    assert fr[2]["review"] is None and fr[2]["regions"] == []


def test_promote_accepts_the_frame_and_redoes_its_neighbours(session):
    call(session, "propagate_apply", run_id=started(session))
    r = call(session, "propagate_start", video_id=vid(session), mode="promote", t=3 / 15, tags=["FD"])
    assert r["frames"] == 4
    call(session, "propagate_apply", run_id=r["run_id"])
    fr = frames_by_index(session)
    assert fr[3]["review"]["state"] == "accepted"
    assert fr[2]["review"]["run"] == r["run_id"] and fr[4]["review"]["run"] == r["run_id"]


def test_export_reviewed_only_leaves_todo_frames_out_and_is_remembered(session, monkeypatch):
    call(session, "propagate_apply", run_id=started(session))
    call(session, "set_review_state", video_id=vid(session), t=1 / 15, state="accepted")
    seen = {}
    monkeypatch.setattr("prolabeller.rpc.export_vott_json", lambda p, video_paths, exclude: seen.update(
        exclude=set(exclude)) or type("R", (), {"json_path": "x", "count": 0, "previous": None})())
    r = call(session, "export", include_unreviewed=False)
    assert len(seen["exclude"]) == 4 and r["excluded"] == 4
    assert session.sidecar.data["export_unreviewed"] is False
    call(session, "export")
    assert len(seen["exclude"]) == 4  # remembered
```

- [ ] **Step 2: Run to verify failure**

Run: `cd engine && PYTHONPATH=src uv run pytest tests/test_rpc_propagate.py -q`
Expected: FAIL (`unknown method 'propagate_apply'`).

- [ ] **Step 3: Implement in `rpc.py`**

Replace `set_frame_regions` with `_write_frame` + the RPC method:

```python
    def _write_frame(self, video_id: str, t: float, regions: list[dict], annotator: str,
                     provenance: dict, stats: dict | None) -> tuple[str, list[dict]]:
        """Write one frame (VoTT files + region provenance); the caller saves the sidecar."""
        p = self._require_project()
        if video_id not in p.data["assets"]:
            raise RpcError(f"unknown video {video_id}")
        frame_id = make_frame_asset(p.data["assets"][video_id], snap_timestamp(t, p.fps), p.fps)["id"]
        old = [dict(r) for r in p.regions(frame_id)]
        frame_id = set_frame_regions(p, video_id, t, regions)
        self.sidecar.record_frame(frame_id, old=old, new=regions, annotator=annotator,
                                  provenance=provenance or {}, stats=stats)
        return frame_id, old

    def set_frame_regions(self, video_id: str, t: float, regions: list[dict], annotator: str = "",
                          provenance: dict | None = None, stats: dict | None = None) -> dict:
        frame_id, old = self._write_frame(video_id, t, regions, annotator, provenance or {}, stats)
        review = self.sidecar.review(frame_id)
        if review and review["state"] != "corrected" and old != regions:
            self.sidecar.set_review_state(frame_id, "corrected", annotator)  # hand edit of a propagated frame
        self.sidecar.save()
        p = self.project
        return {"frame": self._frame_info(p.data["assets"][frame_id]), "video_state": p.data["assets"][video_id]["state"]}
```

Add:

```python
    def propagate_apply(self, run_id: str, annotator: str = "") -> dict:
        run = self._pending.pop(run_id, None)
        if run is None:
            raise RpcError("This propagation is no longer available: run it again.")
        vid = run["video_id"]
        anchors = self._anchors(vid)
        snapshot = []  # (frame id, t, regions before, review before)
        if run["promoted"] is not None:
            fid = self._frame_id(vid, run["promoted"])
            review = self.sidecar.review(fid)
            if review and review["state"] in ("todo", "rejected"):
                snapshot.append((fid, self._grid_t(run["promoted"]), None, copy.deepcopy(review)))
                self.sidecar.set_review_state(fid, "accepted", annotator)
        written = 0
        for r in run["frames"]:
            if r.index in anchors:
                continue  # became one of the user's frames while SAM was working: never overwritten
            t = self._grid_t(r.index)
            fid = self._frame_id(vid, r.index)
            old_review = copy.deepcopy(self.sidecar.review(fid))
            source = self._frame_id(vid, r.source)
            regions = [make_region(tag, pts) for tag in sorted(r.polygons) for pts in r.polygons[tag]]
            prov = {g["id"]: {"tool": "propagated", "propagation": {"run": run_id, "from": source}} for g in regions}
            _, old = self._write_frame(vid, t, regions, annotator, prov, None)
            self.sidecar.set_review(fid, {"run": run_id, "from": source, "state": "todo", "suspicious": r.reason,
                                          "model": run["model"], "device": run["device"]})
            snapshot.append((fid, t, old, old_review))
            written += 1
        self.sidecar.add_run(run_id, {"video": vid, "mode": run["mode"], "tags": run["tags"], "frames": written,
                                      "suspicious": sum(1 for f in run["frames"] if f.reason), "ms": run["ms"],
                                      "model": run["model"], "device": run["device"], "by": annotator})
        self.sidecar.save()
        self._undo[run_id] = (vid, snapshot)
        return {"summary": self.summary(), "written": written}

    def propagate_undo(self, run_id: str, annotator: str = "") -> dict:
        if run_id not in self._undo:
            raise RpcError("This propagation can no longer be undone.")
        vid, snapshot = self._undo.pop(run_id)
        removed = 0
        for fid, t, old, old_review in reversed(snapshot):
            review = self.sidecar.review(fid)
            if old is None:  # the promoted frame: back to "to review", unless it was rejected or edited since
                if review and review["state"] == "accepted":
                    self.sidecar.set_review(fid, old_review)
                continue
            if not review or review.get("run") != run_id or review["state"] != "todo":
                continue  # reviewed since: kept
            self._write_frame(vid, t, old, annotator, {}, None)
            self.sidecar.set_review(fid, old_review)
            removed += 1
        self.sidecar.save()
        return {"summary": self.summary(), "removed": removed}

    def set_review_state(self, video_id: str, t: float, state: str, annotator: str = "",
                         regions: list[dict] | None = None, stats: dict | None = None) -> dict:
        p = self._require_project()
        fid = self._frame_id(video_id, self._fps_index(t))
        if self.sidecar.review(fid) is None:
            raise RpcError("This frame was not propagated.")
        if state == "rejected":
            regions = []
        if regions is not None:
            self._write_frame(video_id, t, regions, annotator, {}, stats)
        self.sidecar.set_review_state(fid, state, annotator, ms=(stats or {}).get("active_ms", 0))
        self.sidecar.save()
        return {"frame": self._frame_info(p.data["assets"][fid]), "video_state": p.data["assets"][video_id]["state"]}
```

Replace `export`:

```python
    def export(self, include_unreviewed: bool | None = None) -> dict:
        p = self._require_project()
        if include_unreviewed is None:
            include_unreviewed = self.sidecar.data["export_unreviewed"]
        else:
            self.sidecar.data["export_unreviewed"] = bool(include_unreviewed)
            self.sidecar.save()
        exclude = set() if include_unreviewed else self.sidecar.unreviewed()
        r = export_vott_json(p, video_paths=self.video_paths, exclude=exclude)
        return {"path": str(r.json_path), "count": r.count, "previous": str(r.previous) if r.previous else None,
                "excluded": len(exclude)}
```

Add `"propagate_apply", "propagate_undo", "set_review_state"` to `METHODS`.

- [ ] **Step 4: Run all engine tests**

Run: `cd engine && PYTHONPATH=src uv run pytest -q`
Expected: PASS. If an existing export test calls `export_vott_json` positionally, it is unaffected (`exclude` is keyword-only by position after `reader_factory`).

- [ ] **Step 5: Commit**

```bash
git add engine/src/prolabeller/rpc.py engine/tests/test_rpc_propagate.py
git commit -m "feat(engine): apply/undo a propagation, accept/reject/restore frames, corrected on edit, export reviewed only"
```

---

### Task 11: App — types, history, pure propagation logic

**Files:**
- Modify: `app/src/shared/types.ts`, `app/src/renderer/src/history.ts`
- Create: `app/src/renderer/src/propagation.ts`, `app/src/renderer/src/propagation.test.ts`
- Test: also `app/src/renderer/src/logic.test.ts` (history)

**Interfaces:**
- Produces:
  - types: `ReviewState`, `Review { run: string; from: string; state: ReviewState; suspicious: string | null }`, `FrameInfo.review?: Review | null`, `PropagateMode = "frame" | "interval" | "promote"`, `PropagationPlan { frames; longest; tags; stretches: [number, number][] }`, `PropagationRun { run_id; frames; suspicious; ms } | { cancelled: true }`.
  - history: `FrameChange` (existing shape, `kind?: "frame"`), `PropagationChange { kind: "propagation"; videoId; runId; frames; label }`, `ReviewChange { kind: "review"; videoId; t; beforeState: ReviewState; beforeRegions: Region[]; afterState: ReviewState; label }`, `type Change = FrameChange | PropagationChange | ReviewChange`; `undo()` never puts a propagation on the redo stack.
  - propagation.ts: `CellKind`, `Filter`, `isAnchor(f)`, `cellKind(f)`, `stripCells(framesByIndex)`, `counts(cells)`, `matches(kind, filter)`, `nextToReview(cells, from, filter)`, `bannerLabel(f, hasRegions)`, `reviewKey(key, ctx)`, `LONG_STRETCH = 30`, `N_DEFAULT = 10`, `clampN(n)`, `setIntervalEnd(interval, which, index, anchor)`.

- [ ] **Step 1: Write the failing tests** (`app/src/renderer/src/propagation.test.ts`)

```ts
import { describe, expect, it } from "vitest";
import type { FrameInfo, Review } from "../../shared/types";
import {
  bannerLabel, cellKind, clampN, counts, isAnchor, matches, nextToReview, reviewKey, setIntervalEnd, stripCells,
} from "./propagation";

const square = { id: "r", type: "POLYGON" as const, tags: ["FD"], boundingBox: { height: 1, width: 1, left: 0, top: 0 },
  points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] };
const rev = (state: Review["state"], suspicious: string | null = null): Review => ({ run: "r1", from: "f0", state, suspicious });
const frame = (i: number, review: Review | null, regions = [square]): FrameInfo =>
  ({ id: `f${i}`, timestamp: i / 15, state: regions.length ? 2 : 1, regions, review });

describe("cells", () => {
  it("classifies frames", () => {
    expect(cellKind(frame(0, null))).toBe("key");
    expect(cellKind(frame(1, rev("todo")))).toBe("todo");
    expect(cellKind(frame(2, rev("todo", "FD disappeared")))).toBe("sus");
    expect(cellKind(frame(3, rev("accepted")))).toBe("acc");
    expect(cellKind(frame(4, rev("corrected")))).toBe("cor");
    expect(cellKind(frame(5, rev("rejected"), []))).toBe("rej");
    expect(cellKind(frame(6, null, []))).toBeNull();
  });

  it("anchors are user frames with regions, or reviewed propagated ones", () => {
    expect(isAnchor(frame(0, null))).toBe(true);
    expect(isAnchor(frame(0, null, []))).toBe(false);
    expect(isAnchor(frame(0, rev("todo")))).toBe(false);
    expect(isAnchor(frame(0, rev("accepted")))).toBe(true);
  });

  it("strip = propagated frames plus the user frames between them, in time order", () => {
    const m = new Map([0, 1, 2, 3, 9, 20].map((i) => [i, frame(i, i === 0 || i === 3 || i === 20 ? null : rev("todo"))]));
    expect(stripCells(m).map((c) => [c.index, c.kind])).toEqual([[0, "key"], [1, "todo"], [2, "todo"], [3, "key"], [9, "todo"]]);
  });

  it("counts and filters", () => {
    const cells = [{ index: 1, kind: "todo" }, { index: 2, kind: "sus" }, { index: 3, kind: "acc" }] as const;
    expect(counts([...cells])).toEqual({ todo: 1, sus: 1, acc: 1, cor: 0, rej: 0 });
    expect(matches("sus", "todo")).toBe(true);
    expect(matches("acc", "todo")).toBe(false);
    expect(matches("todo", "sus")).toBe(false);
    expect(matches("acc", "all")).toBe(true);
  });

  it("next to review: after the current one, else the first, in the filter", () => {
    const cells = [{ index: 1, kind: "sus" }, { index: 2, kind: "todo" }, { index: 5, kind: "sus" }] as const;
    expect(nextToReview([...cells], 1, "todo")).toBe(2);
    expect(nextToReview([...cells], 2, "sus")).toBe(5);
    expect(nextToReview([...cells], 5, "sus")).toBe(1);
    expect(nextToReview([{ index: 1, kind: "acc" }], 0, "todo")).toBeNull();
  });
});

describe("banner", () => {
  it("names the state", () => {
    expect(bannerLabel(frame(0, null), true)).toBe("KEY FRAME");
    expect(bannerLabel(null, false)).toBe("UNLABELLED");
    expect(bannerLabel(frame(1, rev("todo")), true)).toBe("PROPAGATED");
    expect(bannerLabel(frame(1, rev("accepted")), true)).toBe("PROPAGATED · ACCEPTED");
    expect(bannerLabel(frame(1, rev("corrected")), true)).toBe("PROPAGATED + CORRECTED");
    expect(bannerLabel(frame(1, rev("rejected"), []), false)).toBe("PROPAGATED · REJECTED");
  });
});

describe("review keys", () => {
  const ctx = { tool: "select", seedPending: false, selectedId: null as string | null, review: rev("todo") as Review | null };
  it("Enter accepts only in Select with nothing pending on a propagated frame", () => {
    expect(reviewKey("Enter", ctx)).toBe("accept");
    expect(reviewKey("Enter", { ...ctx, tool: "polygon" })).toBe("none");
    expect(reviewKey("Enter", { ...ctx, review: null })).toBe("none");
    expect(reviewKey("Enter", { ...ctx, review: rev("rejected") })).toBe("none");
  });
  it("Delete deletes the selected region, otherwise rejects a propagated frame", () => {
    expect(reviewKey("Delete", { ...ctx, selectedId: "r" })).toBe("delete-region");
    expect(reviewKey("Backspace", ctx)).toBe("reject");
    expect(reviewKey("Delete", { ...ctx, review: null })).toBe("none");
    expect(reviewKey("Delete", { ...ctx, review: rev("rejected") })).toBe("none");
  });
});

describe("interval and N", () => {
  it("ends must be anchors; ends are kept in time order", () => {
    expect(setIntervalEnd({ start: null, end: null }, "start", 4, false).error).toMatch(/labelled frame/);
    const a = setIntervalEnd({ start: null, end: null }, "start", 10, true).interval;
    expect(setIntervalEnd(a, "end", 2, true).interval).toEqual({ start: 2, end: 10 });
  });
  it("N stays within 1..100", () => {
    expect(clampN(0)).toBe(1);
    expect(clampN(250)).toBe(100);
    expect(clampN(Number.NaN)).toBe(10);
  });
});
```

Append to `logic.test.ts` (history):

```ts
import { History } from "./history";

describe("history with propagations", () => {
  it("undoing a propagation offers no redo", () => {
    const h = new History();
    h.push({ kind: "propagation", videoId: "v", runId: "r1", frames: 5, label: "Propagate 5 frames" });
    expect(h.undo()?.kind).toBe("propagation");
    expect(h.nextRedo).toBeNull();
  });
});
```

(If `logic.test.ts` already imports `History`/`describe`, reuse the imports.)

- [ ] **Step 2: Run to verify failure**

Run: `cd app && npm test`
Expected: FAIL (cannot resolve `./propagation`).

- [ ] **Step 3: Types** — in `app/src/shared/types.ts`, change `FrameInfo` and add:

```ts
export type ReviewState = "todo" | "accepted" | "corrected" | "rejected";

/** Review of a propagated frame (sidecar only; VoTT never sees it). */
export interface Review {
  run: string;
  from: string; // frame id of the user frame it came from
  state: ReviewState;
  suspicious: string | null; // why it is suspicious, e.g. "ICA disappeared"
}

export interface FrameInfo {
  id: string;
  timestamp: number;
  state: number;
  regions: Region[];
  review?: Review | null;
}

export type PropagateMode = "frame" | "interval" | "promote";

export interface PropagationPlan {
  frames: number;
  longest: number; // frames in the longest stretch (warning above 30)
  tags: string[]; // tags on the frames it starts from
  stretches: [number, number][]; // [t first, t last]
}

export type PropagationRun = { run_id: string; frames: number; suspicious: number; ms: number } | { cancelled: true };
```

Add to `SettingsApi`: `setPropagateN(n: number): Promise<void>;` and to `AppSettings`: `propagateN?: number; // N frames for P / Shift+P (10 by default)`.

- [ ] **Step 4: History** — replace the `Change` interface in `history.ts` with:

```ts
import type { Region, ReviewState } from "../../shared/types";

/** One change of one frame: undo writes `before` back, redo writes `after`. */
export interface FrameChange {
  kind?: "frame";
  videoId: string;
  t: number;
  before: Region[];
  after: Region[];
  label: string; // e.g. "Draw FD", shown as tooltip of the undo arrow
}

/** A whole propagation: undone by the engine in one step (after a confirmation); never redone. */
export interface PropagationChange {
  kind: "propagation";
  videoId: string;
  runId: string;
  frames: number;
  label: string;
}

/** Accept / reject of a propagated frame. */
export interface ReviewChange {
  kind: "review";
  videoId: string;
  t: number;
  beforeState: ReviewState;
  beforeRegions: Region[];
  afterState: ReviewState;
  label: string;
}

export type Change = FrameChange | PropagationChange | ReviewChange;
```

and in `undo()`: `if (c && c.kind !== "propagation") this.undone.push(c);`.

- [ ] **Step 5: Pure logic** (`app/src/renderer/src/propagation.ts`)

```ts
// Pure helpers for propagation and review (no React, no engine): easy to test.
import type { FrameInfo, Review } from "../../shared/types";

export type CellKind = "key" | "todo" | "sus" | "acc" | "cor" | "rej";
export type Filter = "all" | "todo" | "sus";
export interface Cell {
  index: number;
  kind: CellKind;
}

export const N_DEFAULT = 10;
export const LONG_STRETCH = 30; // frames: above this, ask before propagating an interval

export function clampN(n: number): number {
  if (!Number.isFinite(n)) return N_DEFAULT;
  return Math.max(1, Math.min(100, Math.round(n)));
}

/** A user frame: regions, and either not propagated or propagated and then accepted/corrected. */
export function isAnchor(f: FrameInfo | null | undefined): boolean {
  if (!f || f.regions.length === 0) return false;
  return !f.review || f.review.state === "accepted" || f.review.state === "corrected";
}

export function cellKind(f: FrameInfo): CellKind | null {
  const r = f.review;
  if (!r) return f.regions.length ? "key" : null;
  if (r.state === "todo") return r.suspicious ? "sus" : "todo";
  return ({ accepted: "acc", corrected: "cor", rejected: "rej" } as const)[r.state];
}

/** Propagated frames, plus the user frames that sit between the first and the last of them. */
export function stripCells(framesByIndex: Map<number, FrameInfo>): Cell[] {
  const propagated = [...framesByIndex.entries()].filter(([, f]) => f.review).map(([i]) => i);
  if (propagated.length === 0) return [];
  const lo = Math.min(...propagated);
  const hi = Math.max(...propagated);
  const cells: Cell[] = [];
  for (const [i, f] of framesByIndex) {
    const kind = cellKind(f);
    if (!kind) continue;
    if (f.review || (kind === "key" && i >= lo - 1 && i <= hi + 1)) cells.push({ index: i, kind });
  }
  return cells.sort((a, b) => a.index - b.index);
}

export function counts(cells: Cell[]): Record<Exclude<CellKind, "key">, number> {
  const c = { todo: 0, sus: 0, acc: 0, cor: 0, rej: 0 };
  for (const cell of cells) if (cell.kind !== "key") c[cell.kind]++;
  return c;
}

export function matches(kind: CellKind, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "sus") return kind === "sus";
  return kind === "todo" || kind === "sus";
}

/** The next frame to review in the filter: after `from`, else from the start; null when none is left. */
export function nextToReview(cells: Cell[], from: number, filter: Filter): number | null {
  const open = cells.filter((c) => (c.kind === "todo" || c.kind === "sus") && matches(c.kind, filter));
  return (open.find((c) => c.index > from) ?? open[0])?.index ?? null;
}

export function bannerLabel(f: FrameInfo | null, hasRegions: boolean): string {
  const r = f?.review;
  if (!r) return hasRegions ? "KEY FRAME" : "UNLABELLED";
  return { todo: "PROPAGATED", accepted: "PROPAGATED · ACCEPTED", corrected: "PROPAGATED + CORRECTED",
    rejected: "PROPAGATED · REJECTED" }[r.state];
}

export type ReviewKeyAction = "accept" | "reject" | "delete-region" | "none";

/** Enter / Delete / Backspace while reviewing (Select tool). Other tools keep their M1/M2 meaning. */
export function reviewKey(
  key: string,
  ctx: { tool: string; seedPending: boolean; selectedId: string | null; review: Review | null | undefined },
): ReviewKeyAction {
  if (ctx.tool !== "select" || ctx.seedPending) return "none";
  const open = !!ctx.review && ctx.review.state !== "rejected";
  if (key === "Enter") return open ? "accept" : "none";
  if (key === "Delete" || key === "Backspace") {
    if (ctx.selectedId) return "delete-region";
    return open ? "reject" : "none";
  }
  return "none";
}

export interface Interval {
  start: number | null;
  end: number | null;
}

export function setIntervalEnd(iv: Interval, which: "start" | "end", index: number, anchor: boolean):
  { interval: Interval; error?: string } {
  if (!anchor) return { interval: iv, error: `The interval must ${which} on one of your labelled frames.` };
  const next = { ...iv, [which]: index };
  if (next.start !== null && next.end !== null && next.start > next.end) return { interval: { start: next.end, end: next.start } };
  return { interval: next };
}
```

- [ ] **Step 6: Run tests and typecheck**

Run: `cd app && npm test && npm run typecheck`
Expected: PASS. Typecheck may flag `replay` in `Editor.tsx` (uses `c.before`/`c[which]` on the union): narrow there with `if (c.kind === "propagation" || c.kind === "review") return;` as a temporary line at the top of `replay`; Task 13 replaces it.

- [ ] **Step 7: Commit**

```bash
git add app/src/shared/types.ts app/src/renderer/src/history.ts app/src/renderer/src/propagation.ts app/src/renderer/src/propagation.test.ts app/src/renderer/src/logic.test.ts app/src/renderer/src/components/Editor.tsx
git commit -m "feat(app): review types, propagation/review undo entries, pure strip/keys/interval logic"
```

---

### Task 12: App — bar, strip, dialogs, timeline range, remembered N

**Files:**
- Create: `app/src/renderer/src/components/PropagationBar.tsx`, `ReviewStrip.tsx`, `PropagationDialogs.tsx`
- Modify: `app/src/renderer/src/components/Timeline.tsx`, `app/src/renderer/src/styles.css`, `app/src/main/settings.ts`, `app/src/main/index.ts`, `app/src/preload/index.ts`

**Interfaces:**
- Consumes: Task 11 types and helpers.
- Produces (React components, props exactly as below):
  - `PropagationBar({ n, onN, fromReason, onForward, onBack, interval, onStart, onEnd, onRange, busy })` — `fromReason: string | null` (why P is disabled; null = enabled); `interval: Interval`.
  - `ReviewStrip({ cells, current, filter, onFilter, onSeek, onAccept, onReject, onPromote, canAccept, canReject, canPromote })`
  - `StructuresDialog({ title, subtitle, tags, onConfirm(tags: string[]), onCancel })`, `ProgressDialog({ done, total, onCancel })`, `ConfirmDialog({ title, text, confirm, cancel, danger?, onConfirm, onCancel })`
  - `Timeline` gains `range?: [number, number] | null`.
  - `window.settings.setPropagateN(n)`.

- [ ] **Step 1: Remembered N** — `settings.ts`:

```ts
export function setPropagateN(n: number): void {
  const s = loadSettings();
  s.propagateN = n;
  save(s);
}
```

`index.ts`: import it and add `ipcMain.handle("settings:setPropagateN", (_e, n: number) => setPropagateN(n));` next to `setSamSize`. `preload/index.ts`: `setPropagateN: (n) => ipcRenderer.invoke("settings:setPropagateN", n),`.

- [ ] **Step 2: Timeline range** — add `range?: [number, number] | null` to `Props`, and before the ticks:

```tsx
      {range && (
        <div className="range" style={{ left: `${pct(range[0])}%`, width: `${pct(range[1]) - pct(range[0])}%` }} />
      )}
```

- [ ] **Step 3: `PropagationBar.tsx`**

```tsx
import type { Interval } from "../propagation";

interface Props {
  n: number;
  onN: (n: number) => void;
  fromReason: string | null; // why "from this frame" is disabled; null = enabled
  onForward: () => void;
  onBack: () => void;
  interval: Interval;
  onStart: () => void;
  onEnd: () => void;
  onRange: () => void;
  busy: boolean;
}

/** Above the video: propagate from this frame (P / Shift+P) or over an interval ([ ] then the button). */
export function PropagationBar({ n, onN, fromReason, onForward, onBack, interval, onStart, onEnd, onRange, busy }: Props) {
  const off = busy || fromReason !== null;
  const ready = interval.start !== null && interval.end !== null;
  return (
    <div className="prop-bar">
      <span className="prop-label">From this frame</span>
      <button disabled={off} onClick={onBack} title={fromReason ?? "Propagate back (⇧P)"}>
        ◀ Propagate back <kbd>⇧P</kbd>
      </button>
      <button disabled={off} onClick={onForward} title={fromReason ?? "Propagate forward (P)"}>
        Propagate forward ▶ <kbd>P</kbd>
      </button>
      <label className="muted">
        N <input type="number" min={1} max={100} value={n} onChange={(e) => onN(Number(e.target.value))} />
      </label>
      <span className="divider" />
      <span className="prop-label">Interval</span>
      <button disabled={busy} onClick={onStart} className={interval.start !== null ? "selected" : ""}>
        Start <kbd>[</kbd>
      </button>
      <button disabled={busy} onClick={onEnd} className={interval.end !== null ? "selected" : ""}>
        End <kbd>]</kbd>
      </button>
      <button className="primary" disabled={busy || !ready} onClick={onRange}>
        Propagate interval
      </button>
    </div>
  );
}
```

- [ ] **Step 4: `ReviewStrip.tsx`**

```tsx
import { useEffect, useRef } from "react";
import { counts, matches, type Cell, type Filter } from "../propagation";

interface Props {
  cells: Cell[];
  current: number;
  filter: Filter;
  onFilter: (f: Filter) => void;
  onSeek: (index: number) => void;
  onAccept: () => void;
  onReject: () => void;
  onPromote: () => void;
  canAccept: boolean;
  canReject: boolean;
  canPromote: boolean;
}

const FILTERS: [Filter, string][] = [["all", "All"], ["todo", "To review"], ["sus", "Suspicious only"]];

/** Layout version 1: one square per propagated frame, under the timeline. Click or drag to move. */
export function ReviewStrip(p: Props) {
  const strip = useRef<HTMLDivElement>(null);
  const c = counts(p.cells);
  useEffect(() => {
    strip.current?.querySelector(".cell.cur")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [p.current]);
  if (p.cells.length === 0) return null;

  const seekAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-index]");
    if (el) p.onSeek(Number(el.dataset.index));
  };

  return (
    <div className="review">
      <div className="review-head">
        <b>Review</b>
        <span className="muted">
          {c.todo + c.sus} to review · {c.sus} suspicious · {c.acc} accepted · {c.cor} corrected · {c.rej} rejected
        </span>
        <span className="spacer" />
        <div className="filters">
          {FILTERS.map(([k, label]) => (
            <button key={k} className={p.filter === k ? "selected" : ""} onClick={() => p.onFilter(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div
        className="strip"
        ref={strip}
        onMouseDown={(e) => {
          seekAt(e.clientX, e.clientY);
          const move = (ev: MouseEvent) => seekAt(ev.clientX, ev.clientY);
          const up = () => {
            window.removeEventListener("mousemove", move);
            window.removeEventListener("mouseup", up);
          };
          window.addEventListener("mousemove", move);
          window.addEventListener("mouseup", up);
        }}
      >
        {p.cells.map((cell) => (
          <div
            key={cell.index}
            data-index={cell.index}
            className={`cell ${cell.kind} ${cell.index === p.current ? "cur" : ""} ${matches(cell.kind, p.filter) || cell.kind === "key" ? "" : "dim"}`}
            title={`frame ${cell.index + 1}`}
          />
        ))}
      </div>
      <div className="review-head">
        <span className="legend">
          <i className="todo" /> to review <i className="sus" /> suspicious <i className="acc" /> accepted
          <i className="cor" /> corrected <i className="rej" /> rejected <i className="key" /> your frame
        </span>
        <span className="spacer" />
        <button className="ok" disabled={!p.canAccept} onClick={p.onAccept}>✓ Accept <kbd>Enter</kbd></button>
        <button className="bad" disabled={!p.canReject} onClick={p.onReject}>✕ Reject <kbd>Del</kbd></button>
        <button disabled={!p.canPromote} onClick={p.onPromote}>★ Promote &amp; re-propagate</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: `PropagationDialogs.tsx`**

```tsx
import { useState } from "react";
import type { Tag } from "../../../shared/types";

export function StructuresDialog({ title, subtitle, tags, onConfirm, onCancel }: {
  title: string; subtitle: string; tags: Tag[]; onConfirm: (tags: string[]) => void; onCancel: () => void;
}) {
  const [on, setOn] = useState(() => new Set(tags.map((t) => t.name)));
  const toggle = (name: string) => setOn((s) => {
    const n = new Set(s);
    if (n.has(name)) n.delete(name);
    else n.add(name);
    return n;
  });
  const go = () => on.size > 0 && onConfirm(tags.map((t) => t.name).filter((n) => on.has(n)));
  return (
    <div className="modal-backdrop" onKeyDown={(e) => {
      if (e.key === "Enter") go();
      if (e.key === "Escape") onCancel();
      e.stopPropagation();
    }}>
      <div className="modal small" tabIndex={-1} ref={(el) => el?.focus()}>
        <h2>{title}</h2>
        <p className="hint">{subtitle}</p>
        {tags.map((t) => (
          <label key={t.name} className="check">
            <input type="checkbox" checked={on.has(t.name)} onChange={() => toggle(t.name)} />
            <span className="swatch" style={{ background: t.color }} /> {t.name}
          </label>
        ))}
        <div className="modal-buttons">
          <button onClick={onCancel}>Cancel <kbd>Esc</kbd></button>
          <button className="primary" disabled={on.size === 0} onClick={go}>Propagate <kbd>Enter</kbd></button>
        </div>
      </div>
    </div>
  );
}

export function ProgressDialog({ done, total, onCancel }: { done: number; total: number; onCancel: () => void }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="modal-backdrop" onKeyDown={(e) => (e.key === "Escape" && onCancel(), e.stopPropagation())}>
      <div className="modal small" tabIndex={-1} ref={(el) => el?.focus()}>
        <h2>Propagating…</h2>
        <p className="hint">Frame {done} of {total}</p>
        <div className="progress"><i style={{ width: `${pct}%` }} /></div>
        <p className="hint">If you cancel, every frame stays as it was.</p>
        <div className="modal-buttons">
          <button onClick={onCancel}>Cancel <kbd>Esc</kbd></button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, text, confirm, cancel, danger, onConfirm, onCancel }: {
  title: string; text: string; confirm: string; cancel: string; danger?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <div className="modal-backdrop" onKeyDown={(e) => {
      if (e.key === "Enter") onConfirm();
      if (e.key === "Escape") onCancel();
      e.stopPropagation();
    }}>
      <div className="modal small" tabIndex={-1} ref={(el) => el?.focus()}>
        <h2>{title}</h2>
        <p className="hint" style={{ whiteSpace: "pre-wrap" }}>{text}</p>
        <div className="modal-buttons">
          <button onClick={onCancel}>{cancel}</button>
          <button className={danger ? "bad" : "primary"} onClick={onConfirm}>{confirm}</button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 6: Styles** (append to `styles.css`; colours from the chosen mockup)

```css
/* ---------- Propagation + review (M3) ---------- */
:root { --s-todo: #6b7079; --s-sus: #f85149; --s-acc: #3fb950; --s-cor: #e3b341; --s-key: #3d8bfd; }
kbd { font: 11px ui-monospace, Menlo, monospace; background: #17181b; border: 1px solid var(--line); border-bottom-width: 2px; border-radius: 4px; padding: 0 4px; margin-left: 5px; color: var(--muted); }
.prop-bar { display: flex; gap: 6px; align-items: center; padding: 4px 12px; background: var(--panel); border-bottom: 1px solid var(--line); font-size: 12px; flex-wrap: wrap; }
.prop-bar .prop-label { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
.prop-bar input[type="number"] { width: 52px; padding: 3px 5px; }
.prop-bar button.selected { border-color: var(--accent); color: #fff; }
.frame-view.suspicious { outline: 3px solid var(--danger); outline-offset: -3px; }
.sus-flag { position: absolute; top: 46px; right: 16px; background: var(--danger); color: #fff; font-weight: 600; padding: 3px 8px; border-radius: 5px; font-size: 12px; z-index: 3; }
.badge.key { background: var(--s-key); color: #fff; }
.badge.prop { background: #5b4a14; color: #ffd866; }
.badge.acc { background: #1f3a26; color: #7ee2a0; }
.badge.cor { background: #5b4a14; color: #ffd866; outline: 1px solid var(--s-cor); }
.badge.rej { background: #3a1f1f; color: #ff9a94; }
.timeline .range { position: absolute; top: 0; bottom: 0; background: rgba(61, 139, 253, 0.22); border-left: 2px solid var(--accent); border-right: 2px solid var(--accent); }
.review { margin: 0 12px 6px; padding: 6px 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
.review-head { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.review .filters { display: flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.review .filters button { border: 0; border-radius: 0; background: transparent; }
.review .filters button.selected { background: var(--panel-2); color: #fff; }
.strip { display: flex; gap: 2px; height: 22px; overflow-x: auto; cursor: pointer; user-select: none; }
.cell { flex: 1 0 8px; border-radius: 2px; }
.cell.key { flex: 0 0 3px; background: transparent; border-left: 2px solid var(--s-key); }
.cell.todo { background: var(--s-todo); } .cell.sus { background: var(--s-sus); } .cell.acc { background: var(--s-acc); } .cell.cor { background: var(--s-cor); }
.cell.rej { background: repeating-linear-gradient(45deg, #3a3d44 0 3px, #22242a 3px 6px); }
.cell.cur { outline: 2px solid #fff; outline-offset: 1px; }
.cell.dim { opacity: 0.18; }
.legend { display: flex; gap: 6px; align-items: center; color: var(--muted); font-size: 11px; }
.legend i { width: 12px; height: 10px; border-radius: 2px; display: inline-block; margin-left: 6px; }
.legend i.todo { background: var(--s-todo); } .legend i.sus { background: var(--s-sus); } .legend i.acc { background: var(--s-acc); }
.legend i.cor { background: var(--s-cor); } .legend i.rej { background: repeating-linear-gradient(45deg, #3a3d44 0 3px, #22242a 3px 6px); }
.legend i.key { border-left: 2px solid var(--s-key); width: 4px; }
button.ok { background: #1f3a26; border-color: var(--ok); }
button.bad { background: #3a1f1f; border-color: var(--danger); }
.modal.small { width: 420px; }
.modal label.check { flex-direction: row; align-items: center; gap: 8px; color: var(--text); margin: 0; padding: 5px 4px; }
.progress { height: 8px; background: var(--bg); border-radius: 4px; overflow: hidden; margin: 8px 0; }
.progress i { display: block; height: 100%; background: var(--accent); }
```

- [ ] **Step 7: Typecheck**

Run: `cd app && npm run typecheck && npm test`
Expected: PASS (components are not used yet).

- [ ] **Step 8: Commit**

```bash
git add app/src
git commit -m "feat(app): propagation bar, review strip, dialogs, interval on the timeline, remembered N"
```

---

### Task 13: App — wire it into the editor

**Files:**
- Modify: `app/src/renderer/src/components/Editor.tsx`, `app/src/renderer/src/components/FrameCanvas.tsx` (only the `suspicious` class), `app/src/renderer/src/seed.ts` (if `deleteKeyAction` is reused)

**Interfaces:**
- Consumes: everything above. Engine calls: `propagate_plan`, `propagate_start`, `propagate_progress`, `propagate_cancel`, `propagate_apply`, `propagate_undo`, `set_review_state`, `seed_retry`.

- [ ] **Step 1: State and derived values** — in `Editor`, after the seed state:

```tsx
  const [propN, setPropN] = useState(N_DEFAULT);
  const [interval, setInterval_] = useState<Interval>({ start: null, end: null });
  const [filter, setFilter] = useState<Filter>("all");
  const [asking, setAsking] = useState<null | { mode: PropagateMode; params: Record<string, unknown>; plan: PropagationPlan; title: string }>(null);
  const [longAsk, setLongAsk] = useState<null | { mode: PropagateMode; params: Record<string, unknown>; plan: PropagationPlan; title: string }>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [undoAsk, setUndoAsk] = useState<PropagationChange | null>(null);
```

Load `propN` with the other settings (`setPropN(s.propagateN ?? N_DEFAULT)` inside the existing `window.settings.get().then(...)`). Derived:

```tsx
  const cells = useMemo(() => stripCells(framesByIndex), [framesByIndex]);
  const review = current?.review ?? null;
  const anchorHere = isAnchor(current);
  const fromReason = !video?.exists ? "Video not found" : samBlocked ? samBlocked
    : anchorHere ? null : "Go to one of your labelled frames to propagate from it";
```

Imports: `N_DEFAULT, clampN, isAnchor, stripCells, nextToReview, bannerLabel, reviewKey, setIntervalEnd, LONG_STRETCH, cellKind, type Filter, type Interval` from `../propagation`; `PropagationBar`, `ReviewStrip`, `StructuresDialog`, `ProgressDialog`, `ConfirmDialog`; `type PropagateMode, type PropagationPlan, type PropagationRun` from types; `type PropagationChange` from history.

- [ ] **Step 2: The propagation flow** (Steps 1–3 go after the seed-tools section, i.e. after `samBlocked` is defined and before `// ---- keyboard`: the keyboard ref reads them during render)

```tsx
  const tagsOf = (names: string[]) => project.tags.filter((tg) => names.includes(tg.name));

  async function askPropagation(mode: PropagateMode, params: Record<string, unknown>, title: string) {
    if (conflict) return setHint("Reload the project first (it was changed by another program).");
    try {
      await queue.current; // pending saves first: the engine plans from what is on disk
      const plan = await call<PropagationPlan>("propagate_plan", { video_id: videoId, mode, ...params });
      const ask = { mode, params, plan, title };
      if (mode === "interval" && plan.longest > LONG_STRETCH) setLongAsk(ask);
      else setAsking(ask);
    } catch (e) {
      setHint((e as Error).message);
    }
  }

  async function runPropagation(mode: PropagateMode, params: Record<string, unknown>, tags: string[]) {
    setAsking(null);
    setProgress({ done: 0, total: 0 });
    const poll = window.setInterval(() => {
      call<{ done: number; total: number }>("propagate_progress").then((p) => setProgress({ done: p.done, total: p.total })).catch(() => {});
    }, 200);
    try {
      const r = await call<PropagationRun>("propagate_start", { video_id: videoId, mode, tags, detail, ...params });
      if ("cancelled" in r) return setHint("Propagation cancelled: nothing changed.");
      const applied = await call<{ summary: ProjectSummary; written: number }>("propagate_apply", { run_id: r.run_id, annotator });
      setProject(applied.summary);
      history.current.push({ kind: "propagation", videoId, runId: r.run_id, frames: applied.written,
        label: `Propagate ${applied.written} frames` });
      setHistoryVersion((v) => v + 1);
      setToast({ text: `Propagated ${applied.written} frames · ${r.suspicious} suspicious · ${(r.ms / 1000).toFixed(1)} s` });
      setFilter(r.suspicious > 0 ? "sus" : "todo");
    } catch (e) {
      handleError(e);
      void refreshSeedStatus();
    } finally {
      window.clearInterval(poll);
      setProgress(null);
    }
  }

  const propagateFrom = (direction: 1 | -1) =>
    fromReason ? setHint(fromReason)
      : askPropagation("frame", { t, direction, n: propN }, `Propagate ${direction > 0 ? "forward" : "back"} · ${propN} frames`);

  const markInterval = (which: "start" | "end") => {
    if (interval[which] === index) return setInterval_({ start: null, end: null }); // same key again: clear
    const r = setIntervalEnd(interval, which, index, anchorHere);
    if (r.error) return setHint(r.error);
    setInterval_(r.interval);
  };

  const propagateInterval = () => {
    if (interval.start === null || interval.end === null) return setHint("Mark the start ([) and the end (]) first.");
    void askPropagation("interval", { t_start: indexToTime(interval.start, fps), t_end: indexToTime(interval.end, fps) },
      `Propagate interval · frames ${interval.start + 1}–${interval.end + 1}`);
  };

  const promote = () =>
    void askPropagation("promote", { t }, "Promote & re-propagate");
```

- [ ] **Step 3: Review actions**

```tsx
  async function setReview(state: "accepted" | "rejected" | "todo" | "corrected", regionsToRestore?: Region[]) {
    if (!review) return;
    const before = { state: review.state, regions: regions };
    try {
      await queue.current;
      const r = await call<{ frame: FrameInfo }>("set_review_state", {
        video_id: videoId, t, state, annotator, regions: regionsToRestore ?? null, stats: meter.current.take(),
      });
      setProject((p) => (p ? withFrame(p, videoId, r.frame) : p));
      return before;
    } catch (e) {
      handleError(e);
    }
  }

  async function review_(state: "accepted" | "rejected") {
    const before = await setReview(state);
    if (!before) return;
    history.current.push({ kind: "review", videoId, t, beforeState: before.state, beforeRegions: before.regions,
      afterState: state, label: state === "accepted" ? "Accept frame" : "Reject frame" });
    setHistoryVersion((v) => v + 1);
    const next = nextToReview(cells.map((c) => (c.index === index ? { ...c, kind: state === "accepted" ? "acc" : "rej" } : c)), index, filter);
    if (next !== null) go(next);
    else if (filter === "sus") setFilter("todo");
  }
```

(`withFrame` already exists in `regions.ts`; it replaces the frame in the summary.)

- [ ] **Step 4: Undo / redo for the new kinds** — replace `replay` and `undo`:

```tsx
  const replay = useCallback(
    async (c: Change | null, which: "before" | "after") => {
      if (!c) return;
      if (c.videoId !== videoId) setVideoId(c.videoId);
      setHistoryVersion((v) => v + 1);
      if (c.kind === "propagation") {
        try {
          const r = await call<{ summary: ProjectSummary; removed: number }>("propagate_undo", { run_id: c.runId, annotator });
          setProject(r.summary);
          setHint(`Propagation undone: ${r.removed} frames removed (frames you reviewed are kept).`);
        } catch (e) {
          handleError(e);
        }
        return;
      }
      setIndex(timeToIndex(c.t, fps));
      if (c.kind === "review") {
        await queue.current;
        const state = which === "before" ? c.beforeState : c.afterState;
        const restore = which === "before" && c.afterState === "rejected" ? c.beforeRegions : null;
        try {
          const r = await call<{ frame: FrameInfo }>("set_review_state", { video_id: c.videoId, t: c.t, state, annotator, regions: restore });
          setProject((p) => (p ? withFrame(p, c.videoId, r.frame) : p));
        } catch (e) {
          handleError(e);
        }
      } else persist(c.videoId, c.t, c[which], {});
      setHint(`${which === "before" ? "Undone" : "Redone"}: ${c.label}`);
    },
    [videoId, fps, persist, annotator, handleError, setProject],
  );
  const undo = () => {
    const next = history.current.nextUndo;
    if (next?.kind === "propagation") return setUndoAsk(next); // ask first (the user's own wording)
    void replay(history.current.undo(), "before");
  };
  const redo = () => void replay(history.current.redo(), "after");
```

Remove the temporary narrowing line added in Task 11.

- [ ] **Step 5: Keys** — add to the `latest` ref object: `propagateFrom, markInterval, review_, reviewKeyCtx: { tool, seedPending, selectedId, review }, intervalSet: interval.start !== null || interval.end !== null, clearInterval: () => setInterval_({ start: null, end: null })`. (The existing `else if (e.key === "Escape") setSelectedId(null);` stays after the new Escape line, so Esc first clears a marked interval, then a selection.) In `onKey`:

1. Before the existing `Backspace/Delete` block, insert:

```tsx
      if (!mod && (e.key === "Enter" || e.key === "Delete" || e.key === "Backspace")) {
        const a = reviewKey(e.key, L.reviewKeyCtx);
        if (a === "accept") { void L.review_("accepted"); e.preventDefault(); return; }
        if (a === "reject") { void L.review_("rejected"); e.preventDefault(); return; }
        // "delete-region" and "none" fall through to the M1/M2 handling below
      }
```

2. Replace `else if (key === "p") setTool("polygon");` with:

```tsx
      else if (key === "d") setTool("polygon");
      else if (e.key === "Escape" && L.intervalSet) L.clearInterval();
      else if (key === "p") L.propagateFrom(e.shiftKey ? -1 : 1);
      else if (e.key === "[") L.markInterval("start");
      else if (e.key === "]") L.markInterval("end");
```

3. In the toolbar tool list change `["polygon", "Polygon", "P"]` to `["polygon", "Polygon", "D"]`, and in the shortcuts line add `· P/⇧P propagate · [ ] interval · Enter accept · Del reject`.

While a dialog or the progress window is open, the editor must ignore keys: at the top of `onKey` add `if (document.querySelector(".modal-backdrop")) return;` (dialogs handle their own Enter/Escape).

- [ ] **Step 6: Render** — banner:

```tsx
        <div className={`frame-banner ${regions.length ? "tagged" : ""}`}>
          <span className={`badge ${review ? ({ todo: "prop", accepted: "acc", corrected: "cor", rejected: "rej" } as const)[review.state] : regions.length ? "key" : ""}`}>
            {bannerLabel(current, regions.length > 0)}
          </span>
```

Under the banner (above the seed bar):

```tsx
        <PropagationBar n={propN} onN={(n) => { const v = clampN(n); setPropN(v); void window.settings.setPropagateN(v); }}
          fromReason={fromReason} onForward={() => propagateFrom(1)} onBack={() => propagateFrom(-1)}
          interval={interval} onStart={() => markInterval("start")} onEnd={() => markInterval("end")}
          onRange={propagateInterval} busy={progress !== null} />
```

Suspicious frame: pass `suspicious={review?.state === "todo" && !!review.suspicious}` to `FrameCanvas` and add `${suspicious ? "suspicious" : ""}` to its `frame-view` class (new optional prop `suspicious?: boolean`); after the canvas: `{review?.state === "todo" && review.suspicious && <div className="sus-flag">⚠ Suspicious: {review.suspicious}</div>}`.

Timeline: `<Timeline ... range={interval.start !== null && interval.end !== null ? [interval.start, interval.end] : interval.start !== null ? [interval.start, interval.start] : null} />`, then:

```tsx
        <ReviewStrip cells={cells} current={index} filter={filter} onFilter={setFilter} onSeek={go}
          onAccept={() => void review_("accepted")} onReject={() => void review_("rejected")} onPromote={promote}
          canAccept={!!review && review.state !== "rejected"} canReject={!!review && review.state !== "rejected"}
          canPromote={!!review && regions.length > 0} />
```

Dialogs, at the end next to the other modals:

```tsx
      {longAsk && (
        <ConfirmDialog title="Long interval" confirm="Propagate anyway" cancel="Cancel"
          text={`The longest stretch has ${longAsk.plan.longest} frames (${(longAsk.plan.longest / fps).toFixed(1)} s). On long stretches the result may be less reliable.`}
          onCancel={() => setLongAsk(null)} onConfirm={() => { setAsking(longAsk); setLongAsk(null); }} />
      )}
      {asking && (
        <StructuresDialog title={asking.title}
          subtitle={`${asking.plan.frames} frames. Untick the structures you do not want to propagate.`}
          tags={tagsOf(asking.plan.tags)} onCancel={() => setAsking(null)}
          onConfirm={(tags) => void runPropagation(asking.mode, asking.params, tags)} />
      )}
      {progress && <ProgressDialog done={progress.done} total={progress.total} onCancel={() => void call("propagate_cancel")} />}
      {undoAsk && (
        <ConfirmDialog title="Sei sicuro di voler annullare la propagazione?" danger
          text={`The ${undoAsk.frames} propagated frames you have not reviewed yet will be removed. Frames you already accepted or corrected stay.`}
          confirm="Yes, undo propagation" cancel="No, keep it"
          onCancel={() => setUndoAsk(null)}
          onConfirm={() => { setUndoAsk(null); void replay(history.current.undo(), "before"); }} />
      )}
```

- [ ] **Step 7: Typecheck, tests, run the app**

Run: `cd app && npm run typecheck && npm test`, then `npm run dev` with a synthetic or real project (never committed). Check by hand: P on a user frame → popup → progress → strip; Enter/Del; ⌘Z → Italian confirmation; [ ] + Propagate interval; long-interval warning (choose two user frames > 30 frames apart); D selects Polygon.
Expected: all of the above work; no console errors.

- [ ] **Step 8: Commit**

```bash
git add app/src
git commit -m "feat(app): propagate from frame / interval / promote, review strip with Enter/Del, undo with confirmation; Polygon moves to D"
```

---

### Task 14: Export choice, SAM Retry, docs, golden tests, user acceptance

**Files:**
- Modify: `app/src/renderer/src/components/Editor.tsx`, `claude/COMMANDS.md`, `human/PLAN.md`, `human/README.md`
- Delete (after acceptance): `human/mockups/`

**Interfaces:**
- Consumes: `export(include_unreviewed)`, `seed_retry` (Tasks 9–10).

- [ ] **Step 1: Export choice** — add near the other state and memos of `Editor`:

```tsx
  const unreviewed = useMemo(
    () => Object.values(project.frames).flat().filter((f) => f.review?.state === "todo").length,
    [project.frames],
  );
  const [exportAsk, setExportAsk] = useState(false);
```

The Export button calls `unreviewed > 0 ? setExportAsk(true) : void doExport(null)`; `doExport(include: boolean | null)` sends `call("export", include === null ? {} : { include_unreviewed: include })` and adds `r.excluded ? "\n" + r.excluded + " frames not reviewed were left out." : ""` to the toast. Dialog:

```tsx
      {exportAsk && (
        <ConfirmDialog title="Export"
          text={`${unreviewed} propagated frames are not reviewed yet. Include them in the export?`}
          confirm="Save all" cancel="Save reviewed only"
          onConfirm={() => { setExportAsk(false); void doExport(true); }}
          onCancel={() => { setExportAsk(false); void doExport(false); }} />
      )}
```

(Escape on this dialog means "reviewed only"; that is the safe choice.)

- [ ] **Step 2: SAM Retry** — in the toolbar, right after the tool buttons:

```tsx
        {seedStatus?.state === "error" && (
          <button onClick={async () => setSeedStatus(await call<SeedStatus>("seed_retry"))} title={seedStatus.error ?? ""}>
            Retry SAM
          </button>
        )}
```

- [ ] **Step 3: Docs** — `COMMANDS.md`: under "SAM weights (dev)" add one line: "M3 propagation uses the same weights (SAM 2.1 video predictor); nothing else to install." and the new keys (P/⇧P, [ ], Enter, Del, Polygon on D). `human/PLAN.md`: M3 line → "✅ Completato il <date>" after acceptance. `human/README.md`: remove the `mockups/` row when the folder is deleted.

- [ ] **Step 4: All automatic tests + golden tests**

Run: `cd engine && PYTHONPATH=src uv run pytest -q`, then the golden command from `COMMANDS.md` (`PROLABELLER_GOLDEN_DIR=... PROLABELLER_GOLDEN_VIDEO_DIR=... PYTHONPATH=src uv run pytest -k golden`), then `cd app && npm test && npm run typecheck`.
Expected: all pass, except the known golden export failure accepted by the user on 2026-11-11 (second golden case, labelled in ProLabeller after its reference export). Any other golden failure is a regression: stop and fix.

- [ ] **Step 5: CHECKPOINT — user acceptance** (the user does this, Claude guides):
  1. On a real video: propagate forward and back from a frame (keys and buttons), and an interval between two user frames.
  2. Review with the strip: suspicious first, Enter/Del, correct one region, Promote & re-propagate, ⌘Z with the confirmation.
  3. Export both ways; close ProLabeller; open the project in VoTT 2.2.0: propagated frames show as normal polygons; the export opens.

- [ ] **Step 6: Clean up and commit** (after the user's OK)

```bash
git rm -r human/mockups
git add claude/COMMANDS.md human/PLAN.md human/README.md app/src
git commit -m "feat(app): export choice for unreviewed frames, SAM retry; docs: M3 done after user acceptance

The trial layouts in human/mockups are removed: version 1 was chosen and is now the app."
```
