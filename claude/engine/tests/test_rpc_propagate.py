"""Propagation RPCs with a fake tracker: no SAM, synthetic video (conftest gray_video, 30 fps, 4 s, 320x240)."""

import time
from concurrent.futures import Future

import numpy as np
import pytest

from conftest import build_vott_project, polygon
from prolabeller import rpc
from prolabeller.jsonio import read_json, write_json
from prolabeller.rpc import Session, handle
from prolabeller.sidecar import Sidecar
from prolabeller.vott.project import ProjectChangedError, load_project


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


def started(s, **kw):
    params = {"video_id": vid(s), "mode": "interval", "t_start": 0.0, "t_end": 0.4, "tags": ["FD"], **kw}
    return call(s, "propagate_start", **params)["run_id"]


def frames_by_index(s):
    return {round(f["timestamp"] * 15): f for f in s.summary()["frames"][vid(s)]}


def test_apply_writes_vott_polygons_marked_todo(session):
    r = call(session, "propagate_apply", run_id=started(session), annotator="MM")
    assert r["written"] == 5
    fr = frames_by_index(session)
    for i in range(1, 6):
        assert fr[i]["review"]["state"] == "todo" and fr[i]["regions"][0]["type"] == "POLYGON"
        assert fr[i]["regions"][0]["tags"] == ["FD"]
    assert fr[0]["review"] is None and fr[6]["review"] is None  # user frames untouched
    rid = fr[3]["regions"][0]["id"]
    assert session.sidecar.data["regions"][rid]["tool"] == "propagated"


def test_a_user_frame_drawn_meanwhile_is_never_overwritten(session):
    run_id = started(session)
    session.set_frame_regions(vid(session), 0.2, [polygon("FD", 1, 1, 5, 5, "mine")], annotator="MM")  # index 3
    call(session, "propagate_apply", run_id=run_id)
    assert frames_by_index(session)[3]["regions"][0]["id"] == "mine"


def test_editing_a_propagated_frame_marks_it_corrected(session):
    call(session, "propagate_apply", run_id=started(session))
    session.set_frame_regions(vid(session), 0.2, [polygon("FD", 1, 1, 5, 5, "fix")], annotator="MM")
    assert frames_by_index(session)[3]["review"]["state"] == "corrected"


def test_accept_reject_and_restore(session):
    call(session, "propagate_apply", run_id=started(session))
    call(session, "set_review_state", video_id=vid(session), t=1 / 15, state="accepted", annotator="MM")
    before = frames_by_index(session)[2]["regions"]
    call(session, "set_review_state", video_id=vid(session), t=2 / 15, state="rejected", annotator="MM")
    fr = frames_by_index(session)
    assert fr[1]["review"]["state"] == "accepted" and fr[2]["review"]["state"] == "rejected" and fr[2]["regions"] == []
    call(session, "set_review_state", video_id=vid(session), t=2 / 15, state="todo", regions=before)
    assert frames_by_index(session)[2]["regions"] == before


def test_accepted_frames_become_anchors(session):
    call(session, "propagate_apply", run_id=started(session))
    call(session, "set_review_state", video_id=vid(session), t=3 / 15, state="accepted")
    p = call(session, "propagate_plan", video_id=vid(session), mode="interval", t_start=0.0, t_end=0.4)
    assert p["frames"] == 4  # 1-2 and 4-5: frame 3 is now one of the user's


def test_rejected_frames_are_filled_again_by_a_new_propagation(session):
    call(session, "propagate_apply", run_id=started(session))
    call(session, "set_review_state", video_id=vid(session), t=2 / 15, state="rejected")
    call(session, "propagate_apply", run_id=started(session))
    assert frames_by_index(session)[2]["review"]["state"] == "todo" and frames_by_index(session)[2]["regions"]


def test_undo_removes_only_frames_not_reviewed_since(session):
    run_id = started(session)
    call(session, "propagate_apply", run_id=run_id)
    call(session, "set_review_state", video_id=vid(session), t=1 / 15, state="accepted")
    r = call(session, "propagate_undo", run_id=run_id)
    assert r["removed"] == 4
    fr = frames_by_index(session)
    assert fr[1]["review"]["state"] == "accepted" and fr[1]["regions"]
    assert fr[2]["review"] is None and fr[2]["regions"] == []


def test_promote_accepts_the_frame_and_redoes_its_neighbours(session):
    call(session, "propagate_apply", run_id=started(session))
    r = call(session, "propagate_start", video_id=vid(session), mode="promote", t=3 / 15, tags=["FD"])
    assert r["frames"] == 4
    call(session, "propagate_apply", run_id=r["run_id"])
    fr = frames_by_index(session)
    assert fr[3]["review"]["state"] == "accepted"
    assert fr[2]["review"]["run"] == r["run_id"] and fr[4]["review"]["run"] == r["run_id"]


def test_export_reviewed_only_leaves_todo_frames_out_and_is_remembered(session, monkeypatch):
    call(session, "propagate_apply", run_id=started(session))
    call(session, "set_review_state", video_id=vid(session), t=1 / 15, state="accepted")
    seen = {}
    monkeypatch.setattr("prolabeller.rpc.export_vott_json", lambda p, video_paths, exclude: seen.update(
        exclude=set(exclude)) or type("R", (), {"json_path": "x", "count": 0, "previous": None})())
    r = call(session, "export", include_unreviewed=False)
    assert len(seen["exclude"]) == 4 and r["excluded"] == 4
    assert session.sidecar.data["export_unreviewed"] is False
    call(session, "export")
    assert len(seen["exclude"]) == 4  # remembered


class DeferredService(FakeService):
    """Like FakeService, but the work runs when the test says so (SAM is slow: the user can reopen the project)."""

    def propagate(self, work):
        self.work, self.future = work, Future()
        return self.future

    def finish(self):
        self.future.set_result(self.work(FakeTracker(), lambda d, t: None, lambda: False))


def test_a_propagation_from_a_replaced_project_is_dropped(session):
    session.seed = DeferredService()
    reply = handle(session, {"id": 1, "method": "propagate_start", "params": {
        "video_id": vid(session), "mode": "interval", "t_start": 0.0, "t_end": 0.4, "tags": ["FD"]}})
    session.open_project(str(session.project.folder))  # the project is replaced while SAM is still working
    session.seed.finish()
    run_id = reply.result(5)["result"]["run_id"]
    r = handle(session, {"id": 2, "method": "propagate_apply", "params": {"run_id": run_id}})
    assert r["error"]["message"] == "This propagation is no longer available: run it again."
    assert all(f["review"] is None for f in session.summary()["frames"][vid(session)])


def test_machine_writes_are_not_counted_as_the_annotators_saves(session):
    run_id = started(session)
    call(session, "propagate_apply", run_id=run_id, annotator="MM")
    fr = frames_by_index(session)
    for i in range(1, 6):
        assert "MM" not in session.sidecar.data["frames"].get(fr[i]["id"], {})
    assert session.sidecar.data["runs"][run_id]["by"] == "MM"
    call(session, "propagate_undo", run_id=run_id, annotator="MM")
    for i in range(1, 6):
        assert "MM" not in session.sidecar.data["frames"].get(fr[i]["id"], {})


def test_review_state_of_an_unknown_video_is_a_user_message(session):
    r = handle(session, {"id": 1, "method": "set_review_state",
                         "params": {"video_id": "nope", "t": 0.2, "state": "accepted"}})
    assert r["error"]["message"] == "unknown video nope"


def disk(s):
    """What is on disk right now: (VoTT project, sidecar), read afresh."""
    return load_project(s.project.folder), Sidecar.load(s.project.folder, s.project.name)


def vott_saves_the_project(s):
    """VoTT saves the project behind our back."""
    data = read_json(s.project.vott_path)
    data["tags"].append({"name": "added in VoTT", "color": "#000000"})
    time.sleep(0.01)
    write_json(s.project.vott_path, data)


def test_a_conflict_while_applying_leaves_no_untracked_polygons(session, monkeypatch):
    run_id = started(session)
    real, calls = rpc.set_frame_regions, []

    def flaky(*a, **kw):
        calls.append(1)
        if len(calls) == 3:
            raise ProjectChangedError("VoTT saved the project")
        return real(*a, **kw)

    monkeypatch.setattr("prolabeller.rpc.set_frame_regions", flaky)
    r = handle(session, {"id": 1, "method": "propagate_apply", "params": {"run_id": run_id, "annotator": "MM"}})
    assert r["error"]["code"] == "project_changed"
    ids = {i: session._frame_id(vid(session), i) for i in range(1, 6)}
    project, sidecar = disk(session)
    for i in (1, 2):  # written before the conflict: on disk with a review entry
        assert project.regions(ids[i]) and sidecar.review(ids[i])["state"] == "todo"
    for i in (3, 4, 5):
        assert not project.regions(ids[i]) and sidecar.review(ids[i]) is None
    assert sidecar.data["runs"][run_id]["frames"] == 2
    r = call(session, "propagate_undo", run_id=run_id)
    assert r["removed"] == 2
    project, sidecar = disk(session)
    for i in range(1, 6):
        assert not project.regions(ids[i]) and sidecar.review(ids[i]) is None


def test_a_conflict_before_applying_writes_nothing_and_the_run_can_be_applied_again(session):
    run_id = started(session)
    vott_saves_the_project(session)
    r = handle(session, {"id": 1, "method": "propagate_apply", "params": {"run_id": run_id}})
    assert r["error"]["code"] == "project_changed"
    project, sidecar = disk(session)
    assert sidecar.data["propagation"] == {} and sidecar.data["runs"] == {}
    assert all(not project.regions(f["id"]) for i, f in frames_by_index(session).items() if 1 <= i <= 5)
    assert all(f["review"] is None for f in session.summary()["frames"][vid(session)])
    session.project.reload()  # the project is read again, then the same run goes through
    assert call(session, "propagate_apply", run_id=run_id)["written"] == 5


def test_a_conflict_before_applying_a_promotion_changes_nothing(session):
    call(session, "propagate_apply", run_id=started(session))
    r = call(session, "propagate_start", video_id=vid(session), mode="promote", t=3 / 15, tags=["FD"])
    vott_saves_the_project(session)
    r = handle(session, {"id": 1, "method": "propagate_apply", "params": {"run_id": r["run_id"]}})
    assert r["error"]["code"] == "project_changed"
    assert frames_by_index(session)[3]["review"]["state"] == "todo"  # not accepted
    assert disk(session)[1].review(frames_by_index(session)[3]["id"])["state"] == "todo"


def test_a_conflict_while_undoing_keeps_the_rest_of_the_undo(session, monkeypatch):
    run_id = started(session)
    call(session, "propagate_apply", run_id=run_id)
    real, calls = rpc.set_frame_regions, []

    def flaky(*a, **kw):
        calls.append(1)
        if len(calls) == 3:
            raise ProjectChangedError("VoTT saved the project")
        return real(*a, **kw)

    monkeypatch.setattr("prolabeller.rpc.set_frame_regions", flaky)
    r = handle(session, {"id": 1, "method": "propagate_undo", "params": {"run_id": run_id}})
    assert r["error"]["code"] == "project_changed"
    fr = frames_by_index(session)
    project, sidecar = disk(session)
    for i in (5, 4):  # undone, newest first: on disk without regions and without review entry
        assert not project.regions(fr[i]["id"]) and sidecar.review(fr[i]["id"]) is None
    for i in (1, 2, 3):  # not undone yet: still propagated, consistently
        assert project.regions(fr[i]["id"]) and sidecar.review(fr[i]["id"])["state"] == "todo"
    assert call(session, "propagate_undo", run_id=run_id)["removed"] == 3  # the rest can still be undone


def test_the_run_log_keeps_the_plan_parameters(session):
    run_id = started(session)
    call(session, "propagate_apply", run_id=run_id)
    run = session.sidecar.data["runs"][run_id]
    assert run["t_start"] == 0.0 and run["t_end"] == 0.4 and "n" not in run and "t" not in run
    r = call(session, "propagate_start", video_id=vid(session), mode="frame", t=0.4, direction=-1, n=3, tags=["FD"])
    call(session, "propagate_apply", run_id=r["run_id"])
    run = session.sidecar.data["runs"][r["run_id"]]
    assert run["t"] == 0.4 and run["direction"] == -1 and run["n"] == 3 and "t_start" not in run


def test_an_accepted_frame_without_regions_is_never_written(session):
    call(session, "propagate_apply", run_id=started(session))
    call(session, "set_review_state", video_id=vid(session), t=2 / 15, state="rejected")  # emptied
    call(session, "set_review_state", video_id=vid(session), t=2 / 15, state="accepted")  # "nothing here" is right
    p = call(session, "propagate_plan", video_id=vid(session), mode="interval", t_start=0.0, t_end=0.4)
    assert p["frames"] == 4 and p["tags"] == ["FD", "ICA"]  # 1 and 3-5: frame 2 is one of the user's
    run_id = started(session)
    call(session, "propagate_apply", run_id=run_id)
    fr = frames_by_index(session)
    assert fr[2]["review"]["state"] == "accepted" and fr[2]["regions"] == []
    assert fr[1]["review"]["run"] == run_id and fr[1]["regions"]  # FD followed from frame 0 only


def test_undoing_a_hand_edit_back_to_todo_lets_the_propagation_undo_remove_the_frame(session):
    run_id = started(session)
    call(session, "propagate_apply", run_id=run_id)
    machine = frames_by_index(session)[3]["regions"]
    session.set_frame_regions(vid(session), 0.2, [polygon("FD", 1, 1, 5, 5, "fix")], annotator="MM")
    assert frames_by_index(session)[3]["review"]["state"] == "corrected"
    # the app's ⌘Z of that edit: the machine regions and the state they had, in one write
    r = call(session, "set_review_state", video_id=vid(session), t=0.2, state="todo", regions=machine, annotator="MM")
    assert r["frame"]["review"]["state"] == "todo" and r["frame"]["regions"] == machine  # not marked corrected
    assert call(session, "propagate_undo", run_id=run_id)["removed"] == 5
    fr = frames_by_index(session)
    assert fr[3]["review"] is None and fr[3]["regions"] == []


def test_the_summary_tells_the_remembered_export_choice(session, monkeypatch):
    assert session.summary()["export_unreviewed"] is True
    monkeypatch.setattr("prolabeller.rpc.export_vott_json", lambda p, video_paths, exclude: type(
        "R", (), {"json_path": "x", "count": 0, "previous": None})())
    call(session, "export", include_unreviewed=False)
    assert session.summary()["export_unreviewed"] is False


def test_add_mode_adds_a_new_structure_across_the_users_frames_and_keeps_theirs(session):
    v = vid(session)
    call(session, "propagate_apply", run_id=started(session))
    call(session, "set_review_state", video_id=v, t=1 / 15, state="accepted")  # frame 1 is now the user's
    frame_plan = handle(session, {"id": 1, "method": "propagate_plan",
                                  "params": {"video_id": v, "mode": "frame", "t": 0.0, "direction": 1, "n": 3}})
    assert "already one of yours" in frame_plan["error"]["message"]
    # a new structure drawn on frame 0, then added forward
    session.set_frame_regions(v, 0.0, [polygon("FD", 100, 80, 60, 50, "u0"), polygon("ICA", 10, 10, 40, 40, "n0")])
    p = call(session, "propagate_plan", video_id=v, mode="add", t=0.0, direction=1, n=3)
    assert p["frames"] == 3 and p["missing"] == ["ICA"]
    before = {i: f["regions"] for i, f in frames_by_index(session).items()}
    run_id = call(session, "propagate_start", video_id=v, mode="add", t=0.0, direction=1, n=3, tags=["ICA"])["run_id"]
    assert call(session, "propagate_apply", run_id=run_id)["written"] == 3
    fr = frames_by_index(session)
    for i in (1, 2, 3):
        assert fr[i]["regions"][:len(before[i])] == before[i]  # what was there is untouched
        assert [g["tags"] for g in fr[i]["regions"][len(before[i]):]] == [["ICA"]]
        assert fr[i]["review"]["state"] == "todo"  # the accepted frame 1 goes back to review
    call(session, "propagate_undo", run_id=run_id)
    fr = frames_by_index(session)
    assert fr[1]["regions"] == before[1] and fr[1]["review"]["state"] == "accepted"
