import threading
import time

import numpy as np
import pytest

from prolabeller.seed.sam import SeedError
from prolabeller.seed.service import SeedService


class FakeSeeder:
    def __init__(self, size):
        self.size = "large" if size == "auto" else size
        self.device = "mps"
        self.prepared = []
        self.entered = threading.Event()  # set when the worker is inside prepare()
        self.gate = threading.Event()
        self.gate.set()

    def prepare(self, key, rgb):
        self.entered.set()
        self.gate.wait(5)
        if not self.prepared or self.prepared[-1] != key:
            self.prepared.append(key)

    def predict(self, points, labels, box):
        m = np.zeros((100, 100), bool)
        m[20:80, 20:80] = True
        return m


@pytest.fixture
def made(tmp_path):
    (tmp_path / "sam2.1_hiera_large.pt").write_bytes(b"x")
    seeders = []

    def factory(size):
        seeders.append(FakeSeeder(size))
        return seeders[-1]

    service = SeedService(tmp_path, factory)
    yield service, seeders
    service.shutdown()


IMG = np.zeros((100, 100, 3), np.uint8)


def configure_promptly(service, size):
    """Call configure() from another thread and fail if it does not return at once (it must never wait for the worker)."""
    box = {}
    t = threading.Thread(target=lambda: box.update(status=service.configure(size)), daemon=True)
    t.start()
    t.join(2)
    assert not t.is_alive(), "configure() blocked behind the worker"
    return box["status"]


def test_status_before_loading(made):
    service, seeders = made
    s = service.status()
    assert s == {"available": True, "sizes": ["large"], "size": "auto", "device": None, "state": "idle", "error": None}
    assert seeders == []  # nothing loaded until first use


def test_prepare_loads_once_and_reports(made):
    service, seeders = made
    r = service.prepare("v@1", IMG).result(5)
    assert r["stale"] is False and r["size"] == "large" and r["device"] == "mps"
    service.prepare("v@2", IMG).result(5)
    assert len(seeders) == 1 and seeders[0].prepared == ["v@1", "v@2"]
    assert service.status()["state"] == "ready"


def test_older_prepare_is_stale_when_a_newer_one_is_waiting(made):
    service, seeders = made
    service.prepare("v@0", IMG).result(5)
    seeders[0].entered.clear()
    seeders[0].gate.clear()  # block the worker on the next prepare
    first = service.prepare("v@1", IMG)
    assert seeders[0].entered.wait(5)  # the worker is busy with v@1 before the others arrive
    second = service.prepare("v@2", IMG)
    third = service.prepare("v@3", IMG)
    seeders[0].gate.set()
    assert first.result(5)["stale"] is False  # already running when the others came
    assert second.result(5) == {"stale": True}
    assert third.result(5)["stale"] is False
    assert seeders[0].prepared == ["v@0", "v@1", "v@3"]


def test_sam_returns_polygons_in_output_size(made):
    service, _ = made
    r = service.sam("v@1", IMG, [[50, 50]], [1], None, 30, (200, 200)).result(5)
    assert len(r["polygons"]) == 1
    assert max(p["x"] for p in r["polygons"][0]) > 150  # scaled to 200 px


def test_sam_without_prompts_gives_nothing(made):
    service, _ = made
    assert service.sam("v@1", IMG, [], [], None, 30, (100, 100)).result(5)["polygons"] == []


def test_configure_drops_the_model_when_size_changes(made):
    service, seeders = made
    service.prepare("v@1", IMG).result(5)
    assert service.configure("large")["state"] in ("idle", "ready")
    service.prepare("v@2", IMG).result(5)
    assert len(seeders) == 2 and seeders[1].size == "large"


def test_configure_does_not_wait_for_a_running_prepare(made):
    service, seeders = made
    service.prepare("v@0", IMG).result(5)
    seeders[0].entered.clear()
    seeders[0].gate.clear()  # block the worker inside prepare()
    first = service.prepare("v@1", IMG)
    assert seeders[0].entered.wait(5)
    try:
        status = configure_promptly(service, "base_plus")  # returns while the worker is still busy
        # the model in memory is about to be replaced: report the new setting, no device
        assert status["size"] == "base_plus" and status["device"] is None and status["state"] == "idle"
    finally:
        seeders[0].gate.set()
    assert first.result(5)["stale"] is False  # the running prepare finishes on the old model
    r = service.prepare("v@2", IMG).result(5)
    assert len(seeders) == 2 and seeders[1].size == "base_plus"
    assert r["size"] == "base_plus" and r["device"] == "mps"
    assert seeders[0].prepared == ["v@0", "v@1"] and seeders[1].prepared == ["v@2"]
    s = service.status()
    assert s["size"] == "base_plus" and s["device"] == "mps" and s["state"] == "ready"


def test_configure_does_not_wait_for_a_model_load(tmp_path):
    (tmp_path / "sam2.1_hiera_large.pt").write_bytes(b"x")
    entered, gate, seeders = threading.Event(), threading.Event(), []

    def slow_factory(size):
        entered.set()
        gate.wait(5)
        seeders.append(FakeSeeder(size))
        return seeders[-1]

    service = SeedService(tmp_path, slow_factory)
    try:
        first = service.prepare("v@1", IMG)
        assert entered.wait(5)  # the worker is inside the model load
        status = configure_promptly(service, "base_plus")
        assert status["state"] == "loading" and status["size"] == "base_plus"
        gate.set()
        assert first.result(5)["stale"] is False
        assert service.status()["state"] == "idle"  # built for the old setting: replaced on the next use
        service.prepare("v@2", IMG).result(5)
        assert [s.size for s in seeders] == ["large", "base_plus"]
        assert service.status()["state"] == "ready"
    finally:
        gate.set()
        service.shutdown()


def test_configure_with_the_same_size_does_not_rebuild(made):
    service, seeders = made
    service.prepare("v@1", IMG).result(5)
    assert service.configure("auto")["state"] == "ready"
    service.prepare("v@2", IMG).result(5)
    assert len(seeders) == 1 and seeders[0].prepared == ["v@1", "v@2"]


def test_configure_back_to_the_loaded_size_does_not_rebuild(made):
    service, seeders = made
    service.prepare("v@1", IMG).result(5)
    assert service.configure("base_plus")["device"] is None
    s = service.configure("auto")  # changed its mind before anything used the new setting
    assert s["state"] == "ready" and s["size"] == "large" and s["device"] == "mps"
    service.prepare("v@2", IMG).result(5)
    assert len(seeders) == 1


def test_load_error_is_reported(tmp_path):
    def broken(size):
        raise SeedError("SAM model not found")

    service = SeedService(tmp_path, broken)
    with pytest.raises(SeedError):
        service.prepare("v@1", IMG).result(5)
    assert service.status()["state"] == "error" and "not found" in service.status()["error"]
    service.shutdown()


def test_a_dropped_model_is_released(made):
    service, seeders = made
    released = []
    service.prepare("k", IMG).result(5)
    seeders[0].release = lambda: released.append(True)
    service.configure("base_plus")
    service.prepare("k2", IMG).result(5)
    assert released == [True]


def test_propagate_runs_work_with_the_model_and_reports_progress(made):
    service, seeders = made
    seen = {}

    def work(seeder, progress, should_stop):
        progress(3, 10)
        seen["progress"] = service.propagation_progress()
        return {"size": seeder.size, "stop": should_stop()}

    assert service.propagate(work).result(5) == {"size": "large", "stop": False}
    assert seen["progress"] == {"done": 3, "total": 10, "running": True}
    assert service.propagation_progress()["running"] is False


def test_cancel_is_seen_by_the_work(made):
    service, _ = made
    started, release = threading.Event(), threading.Event()

    def work(seeder, progress, should_stop):
        started.set()
        release.wait(5)
        return {"stop": should_stop()}

    f = service.propagate(work)
    started.wait(5)
    service.cancel_propagation()
    release.set()
    assert f.result(5) == {"stop": True}


def test_retry_clears_a_load_error(tmp_path):
    (tmp_path / "sam2.1_hiera_large.pt").write_bytes(b"x")

    def broken(size):
        raise SeedError("bad weights")

    service = SeedService(tmp_path, broken)
    with pytest.raises(SeedError):
        service.prepare("k", IMG).result(5)
    assert service.status()["state"] == "error"
    assert service.retry()["state"] == "idle" and service.status()["error"] is None
    service.shutdown()


def test_a_second_propagation_is_refused_while_one_runs(made):
    service, _ = made
    started, release = threading.Event(), threading.Event()

    def first(seeder, progress, should_stop):
        progress(2, 5)
        started.set()
        release.wait(5)
        return {"stop": should_stop()}

    f = service.propagate(first)
    try:
        assert started.wait(5)
        service.cancel_propagation()
        with pytest.raises(SeedError, match="already running"):
            service.propagate(lambda seeder, progress, should_stop: {"second": True})
        # the first job's progress and cancel state are untouched by the refused call
        assert service.propagation_progress() == {"done": 2, "total": 5, "running": True}
    finally:
        release.set()
    assert f.result(5) == {"stop": True}
    assert service.propagation_progress()["running"] is False
    assert service.propagate(lambda seeder, progress, should_stop: {"again": True}).result(5) == {"again": True}


def test_shutdown_stops_a_running_propagation(made):
    service, _ = made
    started = threading.Event()

    def work(seeder, progress, should_stop):
        started.set()
        for _ in range(500):  # 5 s of "SAM" unless stopped
            if should_stop():
                return {"stop": True}
            threading.Event().wait(0.01)
        return {"stop": False}

    f = service.propagate(work)
    assert started.wait(5)
    closer = threading.Thread(target=service.shutdown)
    t0 = time.perf_counter()
    closer.start()
    closer.join(5)
    assert not closer.is_alive() and time.perf_counter() - t0 < 2
    assert f.result(1) == {"stop": True}
