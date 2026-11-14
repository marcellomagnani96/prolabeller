"""How fast is SAM 2.1 on this computer? Prints numbers only, saves nothing.

    cd engine && PYTHONPATH=src uv run python scripts/bench_sam.py [auto] [cpu]
    PROLABELLER_BENCH_VIDEO=/path/to/real/video.mp4 ...   # real frames (never copied anywhere)
"""

import os
import sys
import time
from pathlib import Path

import numpy as np

from prolabeller.seed.sam import SamSeeder, available_sizes, models_dir


def frames():
    video = os.environ.get("PROLABELLER_BENCH_VIDEO")
    if not video:
        rng = np.random.default_rng(0)
        for _ in range(5):
            yield rng.integers(0, 255, (1080, 1920, 3), dtype=np.uint8)
        return
    from prolabeller.video.frames import FrameReader

    with FrameReader(Path(video)) as reader:
        for t in (10.0, 20.0, 30.0, 40.0, 50.0):
            yield reader.frame_at(t)


def main() -> None:
    directory = models_dir()
    for device in sys.argv[1:] or ["auto", "cpu"]:
        for size in available_sizes(directory):
            t0 = time.perf_counter()
            seeder = SamSeeder(size, directory, device=None if device == "auto" else device)
            load = time.perf_counter() - t0
            reads, clicks = [], []
            for i, img in enumerate(frames()):
                t0 = time.perf_counter()
                seeder.prepare(f"f{i}", img)
                reads.append(time.perf_counter() - t0)
                h, w = img.shape[:2]
                t0 = time.perf_counter()
                seeder.predict([[w / 2, h / 2]], [1], None)
                clicks.append(time.perf_counter() - t0)
            print(f"{seeder.device:5} {size:10} load {load:5.1f} s · read frame {np.median(reads[1:]):.2f} s "
                  f"(first {reads[0]:.2f} s) · click {np.median(clicks) * 1000:.0f} ms")


if __name__ == "__main__":
    main()
