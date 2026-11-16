import numpy as np

from prolabeller.seed.review import AREA_JUMP, MIN_CONFIDENCE, TagResult, frame_reason, merge, nearer_side, suspicion


def test_a_steady_confident_mask_is_not_suspicious():
    assert suspicion("ICA", 1000, 1100, 0.99) is None


def test_disappearing_low_confidence_and_area_jumps_are_suspicious():
    assert suspicion("ICA", 1000, 0, 0.0) == "ICA disappeared"
    assert suspicion("ICA", 0, 0, 0.0) is None  # nothing before, nothing now
    assert "low confidence" in suspicion("ICA", 1000, 1000, MIN_CONFIDENCE - 0.01)
    assert "area" in suspicion("ICA", 1000, int(1000 * AREA_JUMP) + 1, 0.99)
    assert "area" in suspicion("ICA", 1000, int(1000 / AREA_JUMP) - 1, 0.99)


def test_nearer_side_prefers_left_on_a_tie_and_the_only_side_otherwise():
    assert nearer_side(5, 0, 10) == "left"
    assert nearer_side(6, 0, 10) == "right"
    assert nearer_side(6, None, 10) == "right"
    assert nearer_side(6, 0, None) == "left"


def _r(v, reason=None):
    return TagResult(np.full((2, 2), v), 0.9, reason)


def test_merge_takes_the_nearer_side_per_tag_and_the_only_side_when_one_is_missing():
    fwd = {"A": _r(True), "B": _r(True)}
    bwd = {"A": _r(False)}
    out = merge(8, 0, 10, fwd, bwd)
    assert not out["A"].mask.any()  # 8 is nearer to 10: backward result
    assert out["B"].mask.all()  # B only came from the left


def test_frame_reason_is_the_first_reason_in_tag_order():
    assert frame_reason({"B": _r(True, "B disappeared"), "A": _r(True, "A: area ×2.0")}) == "A: area ×2.0"
    assert frame_reason({"A": _r(True)}) is None
