from concurrent.futures import Future
from pathlib import Path

import numpy as np
import pytest

from conftest import build_vott_project
from prolabeller.rpc import Session, handle


class FakeService:
    def __init__(self):
        self.calls = []

    def status(self):
        return {"available": True, "sizes": ["large"], "size": "auto", "device": None, "state": "idle", "error": None}

    def configure(self, size):
        self.calls.append(("configure", size))
        return self.status()

    def prepare(self, key, rgb):
        self.calls.append(("prepare", key, rgb.shape))
        f = Future()
        f.set_result({"stale": False, "ms": 5, "size": "large", "device": "mps"})
        return f

    def sam(self, key, rgb, points, labels, box, detail, out_size):
        self.calls.append(("sam", key, points, labels, box, detail, out_size))
        f = Future()
        f.set_result({"polygons": [], "ms": 1, "size": "large", "device": "mps"})
        return f

    def shutdown(self):
        pass


@pytest.fixture
def session(tmp_path, gray_video):
    s = Session()
    s.seed = FakeService()
    s.open_project(str(build_vott_project(tmp_path / "p", gray_video)))
    return s


def video_id(s):
    return s.project.videos()[0]["id"]


def test_async_methods_reply_with_a_future(session):
    reply = handle(session, {"id": 7, "method": "seed_prepare", "params": {"video_id": video_id(session), "t": 1.0}})
    assert isinstance(reply, Future)
    assert reply.result(5) == {"id": 7, "result": {"stale": False, "ms": 5, "size": "large", "device": "mps"}}
    key = session.seed.calls[0][1]
    assert key == f"{video_id(session)}@1.0" and session.seed.calls[0][2] == (240, 320, 3)


def test_sync_methods_still_reply_directly(session):
    assert handle(session, {"id": 1, "method": "seed_status"})["result"]["available"] is True


def test_seed_sam_passes_frame_pixel_prompts(session):
    params = {"video_id": video_id(session), "t": 1.0, "points": [[10, 20]], "labels": [1],
              "box": [0, 0, 50, 60], "detail": 25}
    handle(session, {"id": 2, "method": "seed_sam", "params": params}).result(5)
    _, key, points, labels, box, detail, out_size = session.seed.calls[-1]
    assert points == [[10.0, 20.0]] and labels == [1] and box == [0.0, 0.0, 50.0, 60.0]
    assert detail == 25 and out_size == (320, 240)


def test_seed_grow_on_a_uniform_frame_covers_it(session):
    r = handle(session, {"id": 3, "method": "seed_grow",
                         "params": {"video_id": video_id(session), "t": 1.0, "seed": [100, 100], "tolerance": 10, "detail": 30}})
    polys = r["result"]["polygons"]
    assert len(polys) == 1
    xs = [p["x"] for p in polys[0]]
    assert min(xs) < 5 and max(xs) > 315


def test_seed_grow_clamps_the_tolerance(session, monkeypatch):
    """The engine does not trust the UI: tolerance is clamped to [TOLERANCE_MIN, TOLERANCE_MAX] before growing."""
    import prolabeller.rpc as rpc

    seen = []
    original = rpc.grow
    monkeypatch.setattr(rpc, "grow", lambda rgb, seed, tol: seen.append(tol) or original(rgb, seed, tol))

    def run(tolerance):
        params = {"video_id": video_id(session), "t": 1.0, "seed": [100, 100], "tolerance": tolerance, "detail": 30}
        return handle(session, {"id": 4, "method": "seed_grow", "params": params})["result"]

    assert run(-5) == run(2) and run(1000) == run(60)
    assert seen == [2, 2, 60, 60]


def test_async_errors_become_error_replies(session):
    def broken(*a):
        f = Future()
        f.set_exception(ValueError("boom"))
        return f

    session.seed.prepare = broken
    reply = handle(session, {"id": 9, "method": "seed_prepare", "params": {"video_id": video_id(session), "t": 1.0}})
    assert reply.result(5) == {"id": 9, "error": {"message": "boom"}}


def test_frame_is_decoded_once_for_view_and_seed(session, monkeypatch):
    reader = session._reader(video_id(session))
    calls = []
    original = reader.frame_at
    monkeypatch.setattr(reader, "frame_at", lambda t: calls.append(t) or original(t))
    session.get_frame(video_id(session), 1.0)
    session.seed_prepare(video_id(session), 1.0)
    assert calls == [1.0]


def test_cancelled_work_becomes_an_error_reply(session):
    """SeedService.shutdown() cancels queued jobs: the waiter must get an error reply, not an exception."""
    cancelled = Future()
    session.seed.prepare = lambda *a: cancelled
    reply = handle(session, {"id": 11, "method": "seed_prepare", "params": {"video_id": video_id(session), "t": 1.0}})
    cancelled.cancel()
    got = reply.result(5)
    assert got["id"] == 11 and "error" in got


def test_seed_polygons_are_saved_and_exported_like_m1_polygons(session):
    """grow -> save with provenance (what the editor does on Enter) -> export: a plain VoTT POLYGON, plus the log."""
    import json

    from prolabeller.jsonio import read_json
    from prolabeller.vott.edit import make_region

    vid = video_id(session)
    grown = handle(session, {"id": 1, "method": "seed_grow",
                             "params": {"video_id": vid, "t": 3.0, "seed": [100, 100], "tolerance": 10, "detail": 12}})
    [polygon] = grown["result"]["polygons"]
    region = make_region("FD", polygon, region_id="seedRegion1")
    seed = {"tolerance": 10, "adjustments": 2}
    saved = session.set_frame_regions(vid, 3.0, [region], annotator="MM",
                                      provenance={"seedRegion1": {"tool": "grow", "seed": seed}})["frame"]

    exported = session.export()
    assert exported["count"] == 3  # the two tagged frames of the fixture + this one
    data = read_json(Path(exported["path"]))
    out = data["assets"][saved["id"]]["regions"]
    assert out == saved["regions"] == [region]  # exactly what was saved, nothing added or lost
    [r] = out
    assert r["type"] == "POLYGON" and r["tags"] == ["FD"] and len(r["points"]) == len(polygon) >= 3
    assert r["points"] == polygon
    xs, ys = [p["x"] for p in r["points"]], [p["y"] for p in r["points"]]
    assert r["boundingBox"] == {"left": min(xs), "top": min(ys), "width": max(xs) - min(xs), "height": max(ys) - min(ys)}
    assert 0 <= min(xs) and max(xs) <= 320 and 0 <= min(ys) and max(ys) <= 240  # inside the image

    side = json.loads((session.project.folder / "Synthetic Case.prolabeller.json").read_text())
    assert side["regions"]["seedRegion1"] | {"created": None} == {
        "frame": saved["id"], "by": "MM", "tool": "grow", "created": None, "copied_from": None,
        "edited": False, "edited_by": [], "seed": seed}
