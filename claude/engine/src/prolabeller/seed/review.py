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
