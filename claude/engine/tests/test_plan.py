import pytest

from prolabeller.seed.plan import PlanError, Stretch, frame_count, longest, plan_from_frame, plan_interval, plan_promote


def test_forward_takes_n_frames():
    assert plan_from_frame({10}, 10, +1, 3, 100) == [Stretch((11, 12, 13), 10, None)]


def test_forward_stops_before_a_user_frame_and_at_the_end():
    assert plan_from_frame({10, 13}, 10, +1, 10, 100) == [Stretch((11, 12), 10, None)]
    assert plan_from_frame({98}, 98, +1, 10, 100) == [Stretch((99,), 98, None)]


def test_backward_goes_down_and_tracks_from_the_right():
    assert plan_from_frame({5, 10}, 10, -1, 10, 100) == [Stretch((6, 7, 8, 9), None, 10)]


def test_from_frame_needs_a_user_frame_and_something_to_do():
    with pytest.raises(PlanError, match="your labelled frames"):
        plan_from_frame({3}, 10, +1, 10, 100)
    with pytest.raises(PlanError, match="Nothing to propagate"):
        plan_from_frame({10, 11}, 10, +1, 10, 100)


def test_interval_fills_every_stretch_between_consecutive_user_frames():
    got = plan_interval({0, 4, 5, 9, 20}, 9, 0)  # ends swapped on purpose
    assert got == [Stretch((1, 2, 3), 0, 4), Stretch((6, 7, 8), 5, 9)]
    assert frame_count(got) == 6 and longest(got) == 3


def test_interval_ends_must_be_user_frames():
    with pytest.raises(PlanError, match="start and end"):
        plan_interval({0, 9}, 0, 8)
    with pytest.raises(PlanError, match="No frames to fill"):
        plan_interval({0, 1}, 0, 1)


def test_promote_redoes_the_open_frames_on_both_sides():
    anchors = {0, 10}
    open_frames = {1, 2, 3, 4, 6, 7, 8, 9, 15, 16}
    assert plan_promote(anchors, open_frames, 5) == [Stretch((1, 2, 3, 4), 0, 5), Stretch((6, 7, 8, 9), 5, 10)]


def test_promote_without_an_anchor_on_one_side_tracks_from_the_promoted_frame_only():
    assert plan_promote({0}, {1, 2, 4, 5}, 3) == [Stretch((1, 2), 0, 3), Stretch((4, 5), 3, None)]
    with pytest.raises(PlanError, match="No propagated frames"):
        plan_promote({0}, set(), 3)


def test_promote_never_walks_into_a_user_frame():
    # frame 3 is both a user frame and in the open set: the walk stops there and uses it as the anchor
    assert plan_promote({0, 3}, {1, 2, 3, 4}, 5) == [Stretch((4,), 3, 5)]
