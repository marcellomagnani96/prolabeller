"""Runs SAM on one background thread so the engine keeps answering (frames, saves) meanwhile.

All model work happens on that single worker, in arrival order. When the user scrolls quickly, every
frame asks to be prepared; a prepare that is no longer the latest request when its turn comes is
skipped ("stale"), so only the frame the user stops on gets read.
"""

import time
from concurrent.futures import Future, ThreadPoolExecutor
from pathlib import Path
from typing import Callable

from .masks import mask_to_polygons
from .sam import SamSeeder, available_sizes, models_dir


class SeedService:
    def __init__(self, directory: Path | None = None, factory: Callable[[str], object] | None = None):
        self._dir = Path(directory) if directory else models_dir()
        self._factory = factory or (lambda size: SamSeeder(size, self._dir))
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="seed")
        self._size = "auto"
        self._seeder = None
        self._state = "idle"
        self._error: str | None = None
        self._latest: str | None = None

    def status(self) -> dict:
        sizes = available_sizes(self._dir)
        s = self._seeder
        return {"available": bool(sizes), "sizes": sizes, "size": s.size if s else self._size,
                "device": s.device if s else None, "state": self._state, "error": self._error}

    def configure(self, size: str) -> dict:
        if size != self._size:
            self._size = size

            def drop():
                self._seeder, self._state, self._error = None, "idle", None

            self._executor.submit(drop).result()
        return self.status()

    def _ensure(self):  # worker thread only
        if self._seeder is None:
            self._state, self._error = "loading", None
            try:
                self._seeder = self._factory(self._size)
            except Exception as e:
                self._state, self._error = "error", str(e)
                raise
            self._state = "ready"
        return self._seeder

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

    def shutdown(self) -> None:
        self._executor.shutdown(wait=True, cancel_futures=True)
