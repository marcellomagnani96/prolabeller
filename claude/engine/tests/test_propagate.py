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
    assert by[2].source == 0 and "FD" in by[2].polygons  # tie at frame 2 (equal distance): left wins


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


class EmptyTracker:
    """Forward: FD is gone from the first frame on (empty mask every frame)."""

    def track(self, frames, start, masks, reverse):
        for i in range(start + 1, len(frames)):
            yield i, {t: (np.zeros_like(m), 0.99) for t, m in masks.items()}


def test_every_frame_where_a_structure_is_missing_is_flagged():
    res = run(EmptyTracker(), frame_at, [Stretch((1, 2, 3, 4), 0, None)], anchors(), {"FD"}, 30, VIDEO,
              lambda d, t: None, lambda: False)
    assert [r.index for r in res] == [1, 2, 3, 4]
    for r in res:
        assert r.reason == "FD disappeared" and "FD" not in r.polygons


def test_a_stretch_without_ticked_structures_is_not_written_nor_decoded():
    a = anchors()
    a[6] = [polygon("ICA", 70, 10, 30, 30, "c1")]
    a[9] = [polygon("ICA", 70, 10, 30, 30, "d1")]
    decoded, seen = [], []

    def counting_frame_at(i):
        decoded.append(i)
        return frame_at(i)

    res = run(FakeTracker(), counting_frame_at, [Stretch((1, 2, 3), 0, 4), Stretch((7, 8), 6, 9)], a, {"FD"}, 30,
              VIDEO, lambda d, t: seen.append((d, t)), lambda: False)
    assert [r.index for r in res] == [1, 2, 3]  # nothing for 7-8: neither end has FD
    assert seen[0] == (0, 3) and seen[-1] == (3, 3)  # the total counts only the first stretch
    assert not set(decoded) & {6, 7, 8, 9}
