import random

import av
import numpy as np
import pytest

from prolabeller.video.frames import FrameReader, encode_jpeg, grid, probe


@pytest.fixture(scope="module")
def decoded(gray_video) -> list[tuple[float, bool, np.ndarray]]:
    """Every frame decoded sequentially as (time, is_keyframe, rgb)."""
    with av.open(str(gray_video)) as c:
        return [(f.time, f.key_frame, f.to_ndarray(format="rgb24")) for f in c.decode(video=0)]


@pytest.fixture(scope="module")
def ground_truth(decoded) -> list[np.ndarray]:
    return [rgb for _, _, rgb in decoded]


@pytest.fixture(scope="module")
def expected_index(decoded):
    """Chromium's choice for a seek to t (verified on the AENEAS exports):
    the last frame starting strictly before t, unless a *keyframe* starts exactly
    at t, in which case that keyframe. t = 0 gives frame 0.
    """
    def _index(t: float) -> int:
        idx = 0
        for i, (ft, key, _) in enumerate(decoded):
            if ft < t - 1e-4 or (key and abs(ft - t) < 1e-4):
                idx = i
        return idx
    return _index


def test_probe(gray_video):
    info = probe(gray_video)
    assert (info.width, info.height) == (320, 240)
    assert info.fps == pytest.approx(30)
    assert info.duration == pytest.approx(4.0, abs=0.05)


def test_grid_is_vott_15fps_timestamps():
    g = grid(4.0)
    assert len(g) == 60 and g[:3] == [0, 0.066667, 0.133333] and g[-1] == 3.933333
    assert grid(1.0, fps=10)[-1] == 0.9


def test_fixture_has_keyframes_on_grid_points(decoded):
    keys = {round(t, 6) for t, key, _ in decoded if key}
    assert {0.0, 1.0} <= keys and len(keys) < len(decoded)


def test_frame_at_matches_chromium_seek_semantics(gray_video, ground_truth, expected_index):
    reader = FrameReader(gray_video)
    for t in grid(4.0):  # at 30 fps every 15 fps grid point is exactly a frame start
        assert np.array_equal(reader.frame_at(t), ground_truth[expected_index(t)]), f"t={t}"
    assert expected_index(1.0) == 30 and expected_index(0.4) == 11  # keyframe vs non-keyframe start
    for t in (0.01, 0.05, 1.51):  # inside a frame interval
        assert np.array_equal(reader.frame_at(t), ground_truth[int(t * 30)]), f"t={t}"


def test_random_access_matches_sequential(gray_video, ground_truth, expected_index):
    reader = FrameReader(gray_video)
    times = grid(4.0)
    random.Random(0).shuffle(times)
    for t in times:
        assert np.array_equal(reader.frame_at(t), ground_truth[expected_index(t)])


def test_frame_past_end_returns_last_frame(gray_video, ground_truth):
    assert np.array_equal(FrameReader(gray_video).frame_at(99), ground_truth[-1])


def test_encode_jpeg_roundtrip(ground_truth):
    data = encode_jpeg(ground_truth[10])
    assert data[:2] == b"\xff\xd8"
    from io import BytesIO

    from PIL import Image
    img = Image.open(BytesIO(data))
    assert img.size == (320, 240)
