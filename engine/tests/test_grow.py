import cv2
import numpy as np
import pytest

from prolabeller.seed.grow import grow


def scene():
    rng = np.random.default_rng(1)
    img = np.clip(rng.normal(100, 6, (120, 160, 3)), 0, 255).astype(np.uint8)
    disk = np.zeros((120, 160), np.uint8)
    cv2.circle(disk, (80, 60), 30, 1, -1)
    img[disk.astype(bool)] = (200, 60, 60)
    return img, disk.astype(bool)


def test_finds_the_coloured_disk():
    img, disk = scene()
    m = grow(img, (80, 60), tolerance=20)
    assert (m & disk).sum() / (m | disk).sum() > 0.9


def test_area_never_shrinks_when_tolerance_grows():
    img, _ = scene()
    areas = [grow(img, (80, 60), t).sum() for t in (5, 10, 20, 40, 60)]
    assert areas == sorted(areas)


def test_region_is_connected_to_the_seed():
    img = np.full((50, 100, 3), 100, np.uint8)
    img[:, 48:52] = (0, 0, 0)  # a dark wall splits two identical halves
    m = grow(img, (10, 25), tolerance=10)
    assert m[25, 10] and not m[25, 90]


def test_seed_outside_is_an_error():
    img, _ = scene()
    with pytest.raises(ValueError):
        grow(img, (500, 5), tolerance=10)
