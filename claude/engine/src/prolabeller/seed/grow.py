"""Classic region growing: from the clicked pixel to its connected neighbours of similar colour.

Colour distance is measured in CIE Lab (close to how we perceive colour) after a light blur
(so video noise does not stop the growth). Tolerance = maximum Lab distance from the seed colour.
"""

import cv2
import numpy as np

TOLERANCE_MIN = 2
TOLERANCE_MAX = 60
TOLERANCE_DEFAULT = 15


def grow(rgb: np.ndarray, seed: tuple[float, float], tolerance: float) -> np.ndarray:
    h, w = rgb.shape[:2]
    x, y = int(seed[0]), int(seed[1])
    if not (0 <= x < w and 0 <= y < h):
        raise ValueError(f"seed point ({seed[0]:.0f}, {seed[1]:.0f}) is outside the frame")
    blurred = cv2.GaussianBlur(rgb, (5, 5), 0)
    lab = cv2.cvtColor(blurred.astype(np.float32) / 255.0, cv2.COLOR_RGB2LAB)
    y0, y1, x0, x1 = max(0, y - 2), min(h, y + 3), max(0, x - 2), min(w, x + 3)
    ref = lab[y0:y1, x0:x1].reshape(-1, 3).mean(axis=0)
    similar = (np.linalg.norm(lab - ref, axis=2) <= tolerance).astype(np.uint8)
    similar[y, x] = 1  # the seed always belongs to its own region, even if the window mean is off
    _, labels = cv2.connectedComponents(similar, connectivity=4)
    return labels == labels[y, x]
