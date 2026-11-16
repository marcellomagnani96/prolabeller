"""Masks (pixel says "structure: yes/no") → VoTT polygons.

VoTT polygons cannot have holes, so only the outer contour of each piece is kept
(holes are closed); pieces smaller than MIN_AREA_FRACTION of the frame are dropped;
each outline is simplified to at most ``detail`` vertices.
"""

import cv2
import numpy as np

MIN_AREA_FRACTION = 0.0005
DETAIL_MIN = 10
DETAIL_MAX = 80


def _simplify(contour: np.ndarray, max_vertices: int) -> np.ndarray:
    """Fewest-error polygon with at most ``max_vertices`` vertices (binary search on the tolerance)."""
    best = contour if len(contour) <= max_vertices else None
    lo, hi = 0.0, cv2.arcLength(contour, True)
    for _ in range(30):
        mid = (lo + hi) / 2
        approx = cv2.approxPolyDP(contour, mid, True)
        if len(approx) <= max_vertices:
            if len(approx) >= 3:
                best = approx
            hi = mid
        else:
            lo = mid
    if best is None:
        best = cv2.approxPolyDP(contour, lo, True)
    return best.reshape(-1, 2)


def mask_to_polygons(mask: np.ndarray, detail: int = 30, out_size: tuple[int, int] | None = None) -> list[list[dict]]:
    detail = max(DETAIL_MIN, min(DETAIL_MAX, int(detail)))
    m = np.ascontiguousarray(mask, dtype=np.uint8)
    h, w = m.shape
    ow, oh = out_size or (w, h)
    sx, sy = ow / w, oh / h
    contours, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    min_area = MIN_AREA_FRACTION * h * w
    polygons = []
    for c in sorted(contours, key=cv2.contourArea, reverse=True):
        if cv2.contourArea(c) < min_area:
            continue
        pts = _simplify(c, detail)
        if len(pts) < 3:
            continue
        polygons.append([
            {"x": round(min(max((x + 0.5) * sx, 0.0), ow), 2), "y": round(min(max((y + 0.5) * sy, 0.0), oh), 2)}
            for x, y in pts
        ])
    return polygons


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
