"""Runs SAM on one background thread so the engine keeps answering (frames, saves) meanwhile.

All model work happens on that single worker, in arrival order. When the user scrolls quickly, every
frame asks to be prepared; a prepare that is no longer the latest request when its turn comes is
skipped ("stale"), so only the frame the user stops on gets read.

The engine's main thread only ever takes a short lock here (status, configure); it never waits for the
worker, so navigation and saves stay responsive while SAM loads or reads a frame.
"""

import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor
from pathlib import Path
from typing import Callable

from .masks import mask_to_polygons
from .sam import SamSeeder, SeedError, available_sizes, models_dir


class SeedService:
    def __init__(self, directory: Path | None = None, factory: Callable[[str], object] | None = None):
        self._dir = Path(directory) if directory else models_dir()
        self._factory = factory or (lambda size: SamSeeder(size, self._dir))
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="seed")
        self._lock = threading.Lock()  # guards everything below; held only for short reads/writes, never while loading
        self._size = "auto"  # the setting the next use must honour
        self._seeder = None
        self._built_for: str | None = None  # the setting _seeder was built for ("auto" may resolve to any size)
        self._loading = False
        self._state = "idle"
        self._error: str | None = None
        self._latest: str | None = None
        self._job = {"done": 0, "total": 0, "running": False}  # progress of the propagation on the worker
        self._stop = False

    def status(self) -> dict:
        sizes = available_sizes(self._dir)
        with self._lock:
            s = self._seeder
            current = s is not None and self._built_for == self._size  # else it is about to be replaced
            return {"available": bool(sizes), "sizes": sizes, "size": s.size if current else self._size,
                    "device": s.device if current else None, "state": self._state, "error": self._error}

    def configure(self, size: str) -> dict:
        """Choose the model size for the next use. Never waits for the worker: the worker swaps models itself."""
        with self._lock:
            if size != self._size:
                self._size = size
                if not self._loading:
                    self._error = None
                    self._state = "ready" if self._seeder is not None and self._built_for == size else "idle"
        return self.status()

    def _ensure(self):  # worker thread only
        with self._lock:
            if self._seeder is not None and self._built_for == self._size:
                return self._seeder
            size = self._size
            old, self._seeder, self._built_for = self._seeder, None, None  # drop the outdated model first
            self._loading, self._state, self._error = True, "loading", None
        if old is not None and hasattr(old, "release"):
            old.release()  # empty the MPS/CUDA cache before loading the next model (parked from M2)
        try:
            seeder = self._factory(size)  # slow: outside the lock
        except Exception as e:
            with self._lock:
                self._loading, self._state, self._error = False, "error", str(e)
            raise
        with self._lock:
            self._seeder, self._built_for, self._loading = seeder, size, False
            # if the setting changed while loading, this model serves the current job only; the next one rebuilds
            self._state = "ready" if self._built_for == self._size else "idle"
        return seeder

    def prepare(self, key: str, rgb) -> Future:
        self._latest = key

        def job():
            if key != self._latest:
                return {"stale": True}
            t0 = time.perf_counter()
            s = self._ensure()
            s.prepare(key, rgb)
            return {"stale": False, "ms": round((time.perf_counter() - t0) * 1000), "size": s.size, "device": s.device}

        return self._executor.submit(job)

    def sam(self, key: str, rgb, points, labels, box, detail: int, out_size: tuple[int, int]) -> Future:
        self._latest = key

        def job():
            t0 = time.perf_counter()
            s = self._ensure()
            if not points and box is None:
                return {"polygons": [], "ms": 0, "size": s.size, "device": s.device}
            s.prepare(key, rgb)
            mask = s.predict(points, labels, box)
            return {"polygons": mask_to_polygons(mask, detail, out_size),
                    "ms": round((time.perf_counter() - t0) * 1000), "size": s.size, "device": s.device}

        return self._executor.submit(job)

    def propagate(self, work) -> Future:
        """Run ``work(seeder, progress, should_stop)`` on the SAM worker, after the model is loaded."""
        with self._lock:
            if self._job["running"]:  # a queued or running job owns _job and _stop until it finishes
                raise SeedError("A propagation is already running.")
            self._job = {"done": 0, "total": 0, "running": True}
            self._stop = False

        def progress(done: int, total: int) -> None:
            with self._lock:
                self._job.update(done=done, total=total)

        def job():
            try:
                return work(self._ensure(), progress, lambda: self._stop)
            finally:
                with self._lock:
                    self._job["running"] = False

        return self._executor.submit(job)

    def propagation_progress(self) -> dict:
        with self._lock:
            return dict(self._job)

    def cancel_propagation(self) -> None:
        self._stop = True

    def retry(self) -> dict:
        """Forget a failed load, so the UI enables SAM again and the next use tries to load."""
        with self._lock:
            if self._state == "error":
                self._state, self._error = "idle", None
        return self.status()

    def shutdown(self) -> None:
        self._stop = True  # a running propagation ends at its next frame instead of keeping SAM busy for minutes
        self._executor.shutdown(wait=True, cancel_futures=True)
