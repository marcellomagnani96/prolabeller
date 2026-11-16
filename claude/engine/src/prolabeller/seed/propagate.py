"""Run a propagation plan: decode each stretch, track from its anchors, merge the two sides, make polygons.

No PyTorch here: the tracker (SamSeeder in production, a fake in tests) does the model work.
Nothing is written to the project: the caller decides what to apply.
"""

from collections.abc import Callable
from contextlib import closing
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


def _unpack(packed: np.ndarray, shape: tuple[int, int]) -> np.ndarray:
    return np.unpackbits(packed, count=shape[0] * shape[1]).reshape(shape).astype(bool)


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
        if not jobs:  # neither end has a ticked structure: nothing to follow, nothing is written (not even empty frames)
            continue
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
            # closing(): a Cancelled raised mid-loop closes the tracker generator before the next one starts
            with closing(tracker.track(sub, len(sub) - 1 if reverse else 0, masks, reverse)) as steps:
                for local, out in steps:
                    if should_stop():
                        raise Cancelled()
                    got = sides[side].setdefault(first + local, {})
                    for tag, (m, conf) in out.items():
                        area = int(m.sum())
                        # kept packed (1 bit per pixel) until the stretch is merged: 8x less memory on long stretches
                        got[tag] = TagResult(np.packbits(m), conf, suspicion(tag, prev[tag], area, conf))
                        if area:  # compare with the last real area, so every empty frame stays flagged
                            prev[tag] = area
                    done += 1
                    progress(done, total)
        offset = 1 if s.left is not None else 0
        for k, i in enumerate(s.frames):
            merged = merge(i, s.left, s.right, sides["fwd"].get(k + offset), sides["bwd"].get(k + offset))
            polygons = {t: p for t, r in merged.items() if (p := mask_to_polygons(_unpack(r.mask, (h, w)), detail, video_size))}
            side = nearer_side(i, s.left, s.right)
            results.append(FrameResult(i, polygons, frame_reason(merged), s.left if side == "left" else s.right))
    return results
