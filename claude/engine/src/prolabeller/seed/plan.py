"""Which frames a propagation fills, and from which of the user's frames ("anchors").

Frames are grid indexes (t = index / fps). Anchors are the user's frames: they are never written.
Every frame between two anchors may be written (empty, not reviewed, or rejected), so a plan that
only ever lists non-anchor frames already obeys "never overwrite".
"""

from dataclasses import dataclass


class PlanError(ValueError):
    pass


@dataclass(frozen=True)
class Stretch:
    frames: tuple[int, ...]  # grid indexes to write, ascending
    left: int | None  # anchor tracked forward into the stretch
    right: int | None  # anchor tracked backward into the stretch


def plan_from_frame(anchors: set[int], start: int, direction: int, n: int, total: int) -> list[Stretch]:
    if start not in anchors:
        raise PlanError("Propagation starts from one of your labelled frames.")
    frames = []
    i = start + direction
    while len(frames) < n and 0 <= i < total and i not in anchors:
        frames.append(i)
        i += direction
    if not frames:
        raise PlanError("Nothing to propagate: the next frame is already one of yours.")
    if direction > 0:
        return [Stretch(tuple(frames), start, None)]
    return [Stretch(tuple(sorted(frames)), None, start)]


def plan_add(anchors: set[int], start: int, direction: int, n: int, total: int) -> list[Stretch]:
    """Like plan_from_frame, but it walks across the user's frames too: the caller only adds missing structures."""
    if start not in anchors:
        raise PlanError("Propagation starts from one of your labelled frames.")
    frames = [i for i in (start + direction * k for k in range(1, n + 1)) if 0 <= i < total]
    if not frames:
        raise PlanError("Nothing to propagate: this is the last frame.")
    if direction > 0:
        return [Stretch(tuple(frames), start, None)]
    return [Stretch(tuple(sorted(frames)), None, start)]


def plan_interval(anchors: set[int], first: int, last: int) -> list[Stretch]:
    first, last = min(first, last), max(first, last)
    if first not in anchors or last not in anchors:
        raise PlanError("The interval must start and end on your labelled frames.")
    inside = sorted(a for a in anchors if first <= a <= last)
    stretches = [Stretch(tuple(range(a + 1, b)), a, b) for a, b in zip(inside, inside[1:]) if b - a > 1]
    if not stretches:
        raise PlanError("No frames to fill between these two frames.")
    return stretches


def plan_promote(anchors: set[int], open_frames: set[int], index: int) -> list[Stretch]:
    open_frames = open_frames - anchors  # a user frame is never written, so the walks stop at it
    stretches = []
    before = []
    i = index - 1
    while i in open_frames:
        before.append(i)
        i -= 1
    if before:
        stretches.append(Stretch(tuple(sorted(before)), i if i in anchors else None, index))
    after = []
    i = index + 1
    while i in open_frames:
        after.append(i)
        i += 1
    if after:
        stretches.append(Stretch(tuple(after), index, i if i in anchors else None))
    if not stretches:
        raise PlanError("No propagated frames next to this one to redo.")
    return stretches


def frame_count(stretches: list[Stretch]) -> int:
    return sum(len(s.frames) for s in stretches)


def longest(stretches: list[Stretch]) -> int:
    return max((len(s.frames) for s in stretches), default=0)
