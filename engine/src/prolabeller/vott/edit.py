"""Change the regions of a frame exactly the way VoTT's editor does.

Observed VoTT 2.2.0 behaviour (see docs/vott-format.md and the M1 plan):
- a frame with regions is "tagged" (state 2) in its ``<id>-asset.json`` and in the ``.vott``;
- a frame whose regions are all removed goes back to "visited" (state 1), file kept;
- new frame assets are appended to the ``.vott`` assets map;
- the parent video becomes tagged too and gets its own metadata file with ``regions: []``;
  VoTT never downgrades it again.
"""

import copy
import random
import string

from .ids import STATE_TAGGED, STATE_VISITED, make_frame_asset, snap_timestamp
from .project import VOTT_VERSION, VottProject

_SHORTID_ALPHABET = string.ascii_letters + string.digits + "_-"


def new_region_id() -> str:
    """VoTT region ids come from the ``shortid`` package: 10 url-safe characters."""
    return "".join(random.choices(_SHORTID_ALPHABET, k=10))


def bounding_box(points: list[dict]) -> dict:
    xs = [p["x"] for p in points]
    ys = [p["y"] for p in points]
    return {"height": max(ys) - min(ys), "width": max(xs) - min(xs), "left": min(xs), "top": min(ys)}


def make_region(tag: str, points: list[dict], region_id: str | None = None) -> dict:
    if len(points) < 3:
        raise ValueError("a polygon needs at least 3 vertices")
    pts = [{"x": p["x"], "y": p["y"]} for p in points]
    return {"id": region_id or new_region_id(), "type": "POLYGON", "tags": [tag],
            "boundingBox": bounding_box(pts), "points": pts}


def _validate(regions: list[dict]) -> None:
    for r in regions:
        if not r.get("tags"):
            raise ValueError(f"region {r.get('id')} has no tag (VoTT would refuse the whole frame)")
        if r.get("type") == "POLYGON" and len(r.get("points", [])) < 3:
            raise ValueError(f"region {r.get('id')} has fewer than 3 vertices")


def set_frame_regions(project: VottProject, video_id: str, t: float, regions: list[dict]) -> str:
    """Replace all regions of the frame at ``t`` of a video; returns the frame asset id."""
    _validate(regions)
    assets = project.data["assets"]
    video = assets[video_id]
    candidate = make_frame_asset(video, snap_timestamp(t, project.fps), project.fps)
    frame_id = candidate["id"]
    project.check_unchanged([frame_id, video_id])

    if frame_id not in assets:
        assets[frame_id] = candidate
    frame = assets[frame_id]
    frame["state"] = STATE_TAGGED if regions else STATE_VISITED

    meta = project.metadata.get(frame_id)
    if meta is None:
        meta = {"asset": copy.deepcopy(frame), "regions": [], "version": VOTT_VERSION}
        project.metadata[frame_id] = meta
    meta["asset"]["state"] = frame["state"]
    meta["regions"] = copy.deepcopy(regions)

    touched = [frame_id]
    if regions and video["state"] != STATE_TAGGED:
        video["state"] = STATE_TAGGED
    if regions and video_id not in project.metadata:
        project.metadata[video_id] = {"asset": copy.deepcopy(video), "regions": [], "version": VOTT_VERSION}
        touched.append(video_id)
    elif regions and project.metadata[video_id]["asset"]["state"] != STATE_TAGGED:
        project.metadata[video_id]["asset"]["state"] = STATE_TAGGED
        touched.append(video_id)

    project.data["lastVisitedAssetId"] = frame_id
    for asset_id in touched:
        project.save_metadata(asset_id)
    project.save_vott()
    return frame_id
