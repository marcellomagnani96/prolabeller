import cv2
import numpy as np
import pytest

from prolabeller.seed.sam import SeedError, SamSeeder, available_sizes, models_dir, pick_device, resolve_size


def test_available_sizes_lists_present_files_in_order(tmp_path):
    (tmp_path / "sam2.1_hiera_base_plus.pt").write_bytes(b"x")
    (tmp_path / "sam2.1_hiera_large.pt").write_bytes(b"x")
    assert available_sizes(tmp_path) == ["large", "base_plus"]
    assert available_sizes(tmp_path / "missing") == []


def test_models_dir_env_override(monkeypatch, tmp_path):
    monkeypatch.setenv("PROLABELLER_MODELS_DIR", str(tmp_path))
    assert models_dir() == tmp_path


def test_device_env_override(monkeypatch):
    monkeypatch.setenv("PROLABELLER_DEVICE", "cpu")
    assert pick_device() == "cpu"


def test_auto_prefers_large_when_accelerated_and_base_plus_on_cpu():
    both = ["large", "base_plus"]
    assert resolve_size("auto", "mps", both) == "large"
    assert resolve_size("auto", "cuda", both) == "large"
    assert resolve_size("auto", "cpu", both) == "base_plus"
    assert resolve_size("auto", "cpu", ["large"]) == "large"  # whatever is installed


def test_explicit_size_must_be_installed():
    assert resolve_size("base_plus", "mps", ["large", "base_plus"]) == "base_plus"
    with pytest.raises(SeedError):
        resolve_size("tiny", "mps", ["large"])
    with pytest.raises(SeedError, match="not found"):
        resolve_size("auto", "mps", [])


needs_weights = pytest.mark.skipif(not available_sizes(models_dir()), reason="SAM weights not installed")


def _disk_scene():
    img = np.zeros((256, 256, 3), np.uint8)
    cv2.circle(img, (128, 128), 50, (255, 255, 255), -1)
    return img, img[..., 0] > 0


@pytest.fixture(scope="module")
def seeder():
    sizes = available_sizes(models_dir())
    return SamSeeder("base_plus" if "base_plus" in sizes else sizes[0], models_dir())


@needs_weights
def test_click_in_the_disk_finds_the_disk(seeder):
    img, disk = _disk_scene()
    seeder.prepare("k1", img)
    m = seeder.predict([[128, 128]], [1], None)
    assert m.shape == disk.shape and (m & disk).sum() / (m | disk).sum() > 0.9


@needs_weights
def test_box_prompt_finds_the_disk(seeder):
    img, disk = _disk_scene()
    seeder.prepare("k1", img)
    m = seeder.predict([], [], [70, 70, 186, 186])
    assert (m & disk).sum() / (m | disk).sum() > 0.9


@needs_weights
def test_warm_up_leaves_no_image_set():
    # The warm-up encodes a dummy image; none of its state may survive construction: a predict before
    # any prepare must fail loudly instead of returning a mask of the dummy's size.
    sizes = available_sizes(models_dir())
    fresh = SamSeeder("base_plus" if "base_plus" in sizes else sizes[0], models_dir())
    assert not fresh._predictor._is_image_set
    with pytest.raises(RuntimeError, match="image must be set"):
        fresh.predict([[1, 1]], [1], None)
    img, disk = _disk_scene()
    fresh.prepare("k1", img)
    m = fresh.predict([[128, 128]], [1], None)
    assert m.shape == disk.shape and (m & disk).sum() / (m | disk).sum() > 0.9


class _FlakyPredictor:
    """Stands in for SAM2ImagePredictor: set_image can be made to fail, like on an out-of-memory frame."""

    def __init__(self):
        self.fail = False
        self.encoded = []

    def set_image(self, image):
        if self.fail:
            raise RuntimeError("encoder failed")
        self.encoded.append(image.shape)


def test_failed_prepare_forgets_the_previous_frame():
    # If encoding a new frame fails, the predictor no longer holds the old frame either: the old key must not
    # make a later prepare() of that old frame a no-op ("An image must be set" on the next click).
    import torch

    seeder = SamSeeder.__new__(SamSeeder)  # no weights, no model: only prepare()'s bookkeeping is under test
    seeder.device, seeder._torch, seeder._predictor, seeder._key = "cpu", torch, _FlakyPredictor(), None
    img = np.zeros((8, 8, 3), np.uint8)
    seeder.prepare("old", img)
    assert seeder._key == "old" and len(seeder._predictor.encoded) == 1
    seeder._predictor.fail = True
    with pytest.raises(RuntimeError, match="encoder failed"):
        seeder.prepare("new", img)
    assert seeder._key is None
    seeder._predictor.fail = False
    seeder.prepare("old", img)  # must encode again, not trust the stale key
    assert len(seeder._predictor.encoded) == 2 and seeder._key == "old"


def _moving_disc(n=8, step=6):
    frames, truth = [], []
    for k in range(n):
        img = np.zeros((256, 256, 3), np.uint8)
        cv2.circle(img, (80 + step * k, 128), 40, (255, 255, 255), -1)
        frames.append(img)
        truth.append(img[..., 0] > 0)
    return frames, truth


def _iou(a, b):
    return np.logical_and(a, b).sum() / np.logical_or(a, b).sum()


@needs_weights
def test_track_follows_a_moving_disc_forward_and_backward(seeder):
    frames, truth = _moving_disc()
    fwd = dict(seeder.track(frames, 0, {"D": truth[0]}, reverse=False))
    assert sorted(fwd) == list(range(1, 8))
    mask, conf = fwd[7]["D"]
    assert _iou(mask, truth[7]) > 0.8 and 0.0 <= conf <= 1.0
    bwd = dict(seeder.track(frames, 7, {"D": truth[7]}, reverse=True))
    assert sorted(bwd) == list(range(0, 7))
    assert _iou(bwd[0]["D"][0], truth[0]) > 0.8


@needs_weights
def test_seed_click_still_works_after_tracking(seeder):
    frames, truth = _moving_disc()
    list(seeder.track(frames, 0, {"D": truth[0]}, reverse=False))
    img, disk = _disk_scene()
    seeder.prepare("after-track", img)
    assert _iou(seeder.predict([[128, 128]], [1], None), disk) > 0.9


def test_fast_attention_matches_torch_and_is_undone():
    # On Apple GPUs tracking swaps torch's fused attention for the plain formula (2x faster there); same maths,
    # applied only on MPS and only while tracking.
    import sam2.modeling.sam.transformer as tr
    import torch
    import torch.nn.functional as F

    from prolabeller.seed.sam import _fast_attention

    q, k, v = torch.randn(1, 1, 16, 8), torch.randn(1, 1, 40, 8), torch.randn(1, 1, 40, 8)
    with _fast_attention("mps"):
        assert tr.F is not F
        out = tr.F.scaled_dot_product_attention(q, k, v)
        assert tr.F.relu is F.relu  # everything else still comes from torch.nn.functional
    assert tr.F is F
    assert torch.allclose(out, F.scaled_dot_product_attention(q, k, v), atol=1e-5)
    with _fast_attention("cpu"):
        assert tr.F is F  # other devices keep the fused kernel


def test_lazy_frames_prepare_one_frame_at_a_time_like_the_full_tensor():
    from prolabeller.seed.sam import _LazyFrames, _frames_tensor

    rng = np.random.default_rng(0)
    frames = [rng.integers(0, 255, (40, 60, 3), dtype=np.uint8) for _ in range(3)]
    lazy = _LazyFrames(frames, 32)
    full = _frames_tensor(frames, 32)
    assert len(lazy) == 3
    for i in range(3):
        assert (lazy[i] == full[i]).all()


def test_prune_memory_keeps_only_the_frames_sam_still_reads():
    from prolabeller.seed.sam import _prune_memory

    state = {"output_dict_per_obj": {0: {"non_cond_frame_outputs": {k: object() for k in range(40)},
                                         "cond_frame_outputs": {0: object()}}}}
    _prune_memory(state, 39, 16)
    obj = state["output_dict_per_obj"][0]
    assert sorted(obj["non_cond_frame_outputs"]) == list(range(23, 40))
    assert 0 in obj["cond_frame_outputs"]  # the starting frame (the user's mask) is never dropped
