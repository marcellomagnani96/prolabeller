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
    # timestamps are VoTT-rounded to 6 decimals
    assert p["stretches"] == [[pytest.approx(1 / 15, abs=1e-6), pytest.approx(3 / 15, abs=1e-6)]]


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
