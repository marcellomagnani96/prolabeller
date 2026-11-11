import cv2
import numpy as np

from prolabeller.seed.masks import mask_to_polygons


def disk(h, w, cx, cy, r):
    m = np.zeros((h, w), np.uint8)
    cv2.circle(m, (cx, cy), r, 1, -1)
    return m.astype(bool)


def raster(poly, h, w, scale=1.0):
    m = np.zeros((h, w), np.uint8)
    pts = np.array([[p["x"] / scale, p["y"] / scale] for p in poly], np.float32).round().astype(np.int32)
    cv2.fillPoly(m, [pts], 1)
    return m.astype(bool)


def iou(a, b):
    return (a & b).sum() / (a | b).sum()


def test_disk_gives_one_polygon_close_to_the_disk():
    m = disk(200, 200, 100, 100, 40)
    polys = mask_to_polygons(m, detail=30)
    assert len(polys) == 1
    assert 3 <= len(polys[0]) <= 30
    assert iou(raster(polys[0], 200, 200), m) > 0.9


def test_two_blobs_give_two_polygons_biggest_first():
    m = disk(200, 300, 70, 100, 40) | disk(200, 300, 230, 100, 25)
    polys = mask_to_polygons(m)
    assert len(polys) == 2
    assert max(p["x"] for p in polys[0]) < 150  # the big one (left) comes first


def test_holes_are_closed():
    m = disk(200, 200, 100, 100, 50) & ~disk(200, 200, 100, 100, 10)
    polys = mask_to_polygons(m)
    assert len(polys) == 1
    assert raster(polys[0], 200, 200)[100, 100]  # the hole centre is inside the polygon


def test_tiny_specks_are_dropped():
    m = disk(200, 200, 100, 100, 40)
    m[5:8, 5:8] = True  # 9 px << 0.05 % of 40 000 px
    assert len(mask_to_polygons(m)) == 1


def test_detail_limits_vertices():
    m = disk(400, 400, 200, 200, 150)
    assert len(mask_to_polygons(m, detail=10)[0]) <= 10
    assert len(mask_to_polygons(m, detail=80)[0]) > 10


def test_out_size_scales_and_points_stay_inside():
    m = np.zeros((100, 100), bool)
    m[0:50, 0:100] = True  # touches the borders
    polys = mask_to_polygons(m, out_size=(200, 200))
    xs = [p["x"] for p in polys[0]]
    ys = [p["y"] for p in polys[0]]
    assert min(xs) >= 0 and max(xs) <= 200 and min(ys) >= 0 and max(ys) <= 200
    assert max(xs) > 190  # scaled ×2


def test_empty_mask_gives_nothing():
    assert mask_to_polygons(np.zeros((50, 50), bool)) == []
