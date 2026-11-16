"""SAM 2.1 (Meta) for single frames (seed tool) and for following structures across frames (propagation).
The only module that imports PyTorch, and only when a SamSeeder is created, so the engine starts fast
and works without SAM installed.

Weights are never downloaded by ProLabeller: they ship with the installer (M4) or, in development,
sit in ~/.cache/prolabeller/models (PROLABELLER_MODELS_DIR overrides).
"""

import contextlib
import os
from pathlib import Path

import numpy as np

SIZES = {  # size -> (checkpoint file, config inside the sam2 package)
    "large": ("sam2.1_hiera_large.pt", "configs/sam2.1/sam2.1_hiera_l.yaml"),
    "base_plus": ("sam2.1_hiera_base_plus.pt", "configs/sam2.1/sam2.1_hiera_b+.yaml"),
    "small": ("sam2.1_hiera_small.pt", "configs/sam2.1/sam2.1_hiera_s.yaml"),
    "tiny": ("sam2.1_hiera_tiny.pt", "configs/sam2.1/sam2.1_hiera_t.yaml"),
}
_AUTO_ORDER = {  # most accurate first where there is acceleration, best compromise first on CPU
    "accelerated": ["large", "base_plus", "small", "tiny"],
    "cpu": ["base_plus", "small", "tiny", "large"],
}
IMG_MEAN = (0.485, 0.456, 0.406)  # sam2.utils.misc.load_video_frames defaults
IMG_STD = (0.229, 0.224, 0.225)


class SeedError(Exception):
    pass


def models_dir() -> Path:
    env = os.environ.get("PROLABELLER_MODELS_DIR")
    return Path(env) if env else Path.home() / ".cache" / "prolabeller" / "models"


def available_sizes(directory: Path) -> list[str]:
    return [s for s, (f, _) in SIZES.items() if (Path(directory) / f).is_file()]


def pick_device() -> str:
    forced = os.environ.get("PROLABELLER_DEVICE")
    if forced:
        return forced
    import torch

    if torch.backends.mps.is_available():
        return "mps"
    if torch.cuda.is_available():
        return "cuda"
    return "cpu"


def resolve_size(size: str, device: str, available: list[str]) -> str:
    if not available:
        raise SeedError(f"SAM model not found (expected weights in {models_dir()}).")
    if size == "auto":
        order = _AUTO_ORDER["cpu" if device == "cpu" else "accelerated"]
        return next(s for s in order if s in available)
    if size not in available:
        raise SeedError(f"SAM {size} is not installed on this computer (installed: {', '.join(available)}).")
    return size


def _frames_tensor(frames: list[np.ndarray], size: int):
    """The tensor sam2 builds from a JPEG folder, built from frames already in memory (decoded by PyAV)."""
    import torch
    from PIL import Image

    mean = torch.tensor(IMG_MEAN)[:, None, None]
    std = torch.tensor(IMG_STD)[:, None, None]
    out = torch.zeros(len(frames), 3, size, size)
    for n, rgb in enumerate(frames):
        img = np.asarray(Image.fromarray(rgb).resize((size, size))) / 255.0
        out[n] = (torch.from_numpy(img).permute(2, 0, 1) - mean) / std
    return out


class _LazyFrames:
    """The frames as sam2 reads them (``images[i]``), each prepared only when SAM reaches it.

    sam2 reads one frame at a time, so the ~12 MB per frame of a prepared tensor is never kept for a whole stretch.
    """

    def __init__(self, frames: list[np.ndarray], size: int):
        self._frames, self._size = frames, size

    def __len__(self) -> int:
        return len(self._frames)

    def __getitem__(self, i: int):
        return _frames_tensor([self._frames[i]], self._size)[0]


def _prune_memory(state, frame_idx: int, keep: int) -> None:
    """Drop SAM's per-frame outputs it will never read again (it looks back at most ``keep`` frames): memory stays
    flat on long stretches and the masks are the same."""
    for obj in state["output_dict_per_obj"].values():
        old = [k for k in obj["non_cond_frame_outputs"] if abs(k - frame_idx) > keep]
        for k in old:
            del obj["non_cond_frame_outputs"][k]


@contextlib.contextmanager
def _frames_from_memory(images, height: int, width: int):
    """sam2's init_state only reads frames from disk: hand it ours instead (no JPEGs of patient video on disk)."""
    import sam2.sam2_video_predictor as svp

    original = svp.load_video_frames

    def load(**kw):
        return images, height, width  # each frame goes to the GPU when SAM reads it

    svp.load_video_frames = load
    try:
        yield
    finally:
        svp.load_video_frames = original


@contextlib.contextmanager
def _fast_attention(device: str):
    """On Apple GPUs torch's fused attention is ~2x slower than the plain formula for SAM's memory attention
    (one head of 256, 4096 queries x ~29k memory tokens): the same maths, tracking 5 structures 40-45 % faster (M3 speed
    investigation). Only while tracking, only on MPS: other devices keep their fused kernels."""
    if not device.startswith("mps"):
        yield
        return
    import sam2.modeling.sam.transformer as tr
    import torch
    import torch.nn.functional as F

    class Functional:  # torch.nn.functional, except for the one function replaced
        @staticmethod
        def scaled_dot_product_attention(q, k, v, dropout_p=0.0):  # dropout is off in inference
            return torch.softmax((q @ k.transpose(-1, -2)) * q.shape[-1] ** -0.5, dim=-1) @ v

        def __getattr__(self, name):
            return getattr(F, name)

    original = tr.F
    tr.F = Functional()
    try:
        yield
    finally:
        tr.F = original


class SamSeeder:
    def __init__(self, size: str, directory: Path, device: str | None = None):
        if not available_sizes(directory):  # fail fast, without importing PyTorch
            raise SeedError(f"SAM model not found (expected weights in {directory}).")
        os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")  # ops not on MPS run on CPU instead of failing
        import torch
        from sam2.build_sam import build_sam2_video_predictor
        from sam2.sam2_image_predictor import SAM2ImagePredictor

        self.device = device or pick_device()
        self.size = resolve_size(size, self.device, available_sizes(directory))
        ckpt, config = SIZES[self.size]
        self._torch = torch
        # One model for both tools: the video predictor is a SAM2Base, so the image predictor can wrap it
        # (checked in the M3 spike). Loading two copies would double the memory (large: ~0.9 GB each).
        self._video = build_sam2_video_predictor(config, str(Path(directory) / ckpt), device=self.device)
        self._predictor = SAM2ImagePredictor(self._video)
        self._key: str | None = None
        # Warm-up: the first set_image/predict on MPS is ~2.5 s slower (kernel compilation). Pay it here,
        # since the seeder is loaded in the background on first SAM use, not on the user's first click.
        dummy = np.zeros((64, 64, 3), np.uint8)
        with torch.inference_mode(), self._context():
            self._predictor.set_image(dummy)
            self._predictor.predict(
                point_coords=np.array([[32, 32]], np.float32),
                point_labels=np.array([1], np.int32),
                multimask_output=True,
            )
        self._predictor.reset_predictor()  # drop the dummy's features: predict() before prepare() must raise
        self._key = None  # and the first real prepare() must always encode

    def _context(self):
        if self.device == "cuda":
            return self._torch.autocast("cuda", dtype=self._torch.bfloat16)
        return contextlib.nullcontext()

    def prepare(self, key: str, rgb: np.ndarray) -> None:
        """Read (encode) the frame once; clicks on the same frame reuse it."""
        if key == self._key:
            return
        # set_image() resets the predictor before encoding: if it fails, the old frame is gone too, so the old
        # key must not survive (a later prepare() of that frame would otherwise be skipped).
        self._key = None
        with self._torch.inference_mode(), self._context():
            self._predictor.set_image(np.ascontiguousarray(rgb))
        self._synchronize()  # GPU work is queued: wait, so "frame read" really means read (and timings are honest)
        self._key = key

    def _synchronize(self) -> None:
        if self.device.startswith("mps"):
            self._torch.mps.synchronize()
        elif self.device.startswith("cuda"):
            self._torch.cuda.synchronize()

    def predict(self, points: list[list[float]], labels: list[int], box: list[float] | None) -> np.ndarray:
        multimask = len(points) == 1 and box is None  # a single click is ambiguous: take SAM's best guess
        with self._torch.inference_mode(), self._context():
            masks, scores, _ = self._predictor.predict(
                point_coords=np.array(points, np.float32) if points else None,
                point_labels=np.array(labels, np.int32) if points else None,
                box=np.array(box, np.float32) if box is not None else None,
                multimask_output=multimask,
            )
        return masks[int(np.argmax(scores))] > 0

    def track(self, frames: list[np.ndarray], start: int, masks: dict[str, np.ndarray], reverse: bool):
        """Follow each tag's mask from frames[start] through the list (backward if ``reverse``).

        Yields (local index, {tag: (bool mask, confidence)}) for every frame but ``start``, in processing order.
        Confidence = mean SAM probability inside the mask (0 when the mask is empty).
        """
        torch = self._torch
        tags = sorted(masks)
        h, w = frames[0].shape[:2]
        images = _LazyFrames(frames, self._video.image_size)
        v = self._video
        keep = max(v.max_obj_ptrs_in_encoder, v.num_maskmem * v.memory_temporal_stride_for_eval)
        with torch.inference_mode(), self._context(), _fast_attention(self.device):
            with _frames_from_memory(images, h, w):
                state = self._video.init_state(video_path="<memory>", offload_video_to_cpu=True)
            try:
                for k, tag in enumerate(tags):
                    self._video.add_new_mask(state, frame_idx=start, obj_id=k, mask=np.asarray(masks[tag], bool))
                for i, obj_ids, logits in self._video.propagate_in_video(state, start_frame_idx=start, reverse=reverse):
                    _prune_memory(state, i, keep)
                    if i == start:
                        continue
                    out = {}
                    for j, oid in enumerate(obj_ids):
                        lg = logits[j, 0]
                        m = lg > 0
                        conf = float(torch.sigmoid(lg[m]).mean()) if bool(m.any()) else 0.0
                        out[tags[oid]] = (m.cpu().numpy(), conf)
                    yield i, out
            finally:
                self._video.reset_state(state)
                self._key = None  # tracking used the model: the next seed click must read its frame again

    def release(self) -> None:
        """Free the model's memory now (MPS/CUDA keep freed blocks cached otherwise)."""
        self._video = self._predictor = None
        import gc

        gc.collect()
        if self.device.startswith("mps"):
            self._torch.mps.empty_cache()
        elif self.device.startswith("cuda"):
            self._torch.cuda.empty_cache()
