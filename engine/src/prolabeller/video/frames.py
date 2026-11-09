"""Frame-accurate video access.

VoTT shows a frame by seeking an HTML5 ``<video>`` (Chromium) to time ``t``. The
image it gets is the last frame that starts *strictly before* ``t`` -- except
when a **keyframe** starts exactly at ``t``: then that keyframe (Chromium's seek
lands on it). ``t = 0`` gives frame 0. Verified against every image of the
AENEAS exports (~45 dB PSNR, colours included).
We replicate this with PyAV (ffmpeg), so the frame ProLabeller shows and exports
for ``#t=...`` is the frame VoTT used.
"""

from dataclasses import dataclass
from io import BytesIO
from pathlib import Path

import av
import numpy as np
from PIL import Image

from ..vott.ids import snap_timestamp

# A frame starting less than this before t counts as starting *at* t, hence not shown
# (timestamps are rounded to 6 decimals, frame times are exact rationals).
_EPS = 1e-4
# Decoding forward is cheaper than seeking for short jumps.
_MAX_FORWARD_DECODE_S = 1.0


@dataclass(frozen=True)
class VideoInfo:
    width: int
    height: int
    duration: float
    fps: float


def probe(path: Path) -> VideoInfo:
    with av.open(str(path)) as c:
        s = c.streams.video[0]
        if s.duration is not None:
            duration = float(s.duration * s.time_base)
        else:
            duration = c.duration / av.time_base
        return VideoInfo(s.codec_context.width, s.codec_context.height, duration, float(s.average_rate))


def grid(duration: float, fps: int = 15) -> list[float]:
    """VoTT frame timestamps ``k / fps`` that fall inside the video."""
    n = int(np.floor(duration * fps - _EPS)) + 1
    return [snap_timestamp(k / fps, fps) for k in range(n)]


class FrameReader:
    """Keeps a video open and returns RGB frames by time. Not thread-safe."""

    def __init__(self, path: Path):
        self.path = Path(path)
        self._container = av.open(str(self.path))
        self._stream = self._container.streams.video[0]
        self._stream.thread_type = "AUTO"
        self._decoder = None
        self._last = None  # last decoded av.VideoFrame
        self._pending = None  # decoded frame with time > requested t, not consumed yet

    def close(self) -> None:
        self._container.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def _seek(self, t: float) -> None:
        target = int(max(t, 0) / self._stream.time_base)
        self._container.seek(target, stream=self._stream, backward=True, any_frame=False)
        self._decoder = self._container.decode(self._stream)
        self._last = None
        self._pending = None

    def _next(self):
        if self._pending is not None:
            f, self._pending = self._pending, None
            return f
        return next(self._decoder, None)

    def frame_at(self, t: float) -> np.ndarray:
        """RGB uint8 array (H, W, 3) of the frame VoTT shows at time ``t``."""

        def shown(f) -> bool:
            return f.time < t - _EPS or (f.key_frame and abs(f.time - t) < _EPS)

        # Continue decoding forward only if we have not passed t yet and t is close.
        last = self._last
        if last is None or not shown(last) or t - last.time > _MAX_FORWARD_DECODE_S:
            # Seek a bit earlier: if t is exactly a keyframe start we need the frame before it.
            self._seek(max(t - 0.5, 0.0))
        while True:
            f = self._next()
            if f is None:  # end of stream: keep the last frame
                break
            if not shown(f):
                self._pending = f
                if self._last is None:  # nothing starts before t (t = 0): first frame
                    self._last = f
                break
            self._last = f
        if self._last is None:
            raise ValueError(f"no frame at t={t} in {self.path}")
        return self._last.to_ndarray(format="rgb24")


def encode_jpeg(rgb: np.ndarray, quality: int = 100) -> bytes:
    buf = BytesIO()
    Image.fromarray(rgb).save(buf, format="JPEG", quality=quality)
    return buf.getvalue()
