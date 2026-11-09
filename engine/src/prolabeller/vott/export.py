"""VoTT JSON export ("Only tagged assets"), identical to VoTT's ``vottJson`` provider.

Writes ``<project folder>/vott-json-export/<name>-export.json`` and one JPEG per
tagged frame. See docs/vott-format.md for every rule reproduced here.
"""

import copy
import re
from collections.abc import Callable
from pathlib import Path

from ..jsonio import write_json
from ..video.frames import FrameReader, encode_jpeg
from .ids import ASSET_TYPE_VIDEO, STATE_TAGGED, file_uri_to_path
from .project import VOTT_VERSION, VottProject

EXPORT_DIR = "vott-json-export"
_DROPPED_KEYS = ("sourceConnection", "targetConnection", "exportFormat")


class ExportError(Exception):
    pass


def tagged_metadata(project: VottProject) -> list[dict]:
    """Metadata of every tagged frame as VoTT's export lists it.

    Order is the *reverse* of the ``.vott`` assets map: VoTT's ``mapAsync``
    (src/common/extensions/array.ts) takes items with ``Array.pop()``.
    """
    result = []
    for asset in project.data["assets"].values():
        if asset["type"] == ASSET_TYPE_VIDEO or asset["state"] != STATE_TAGGED:
            continue
        meta = project.metadata.get(asset["id"])
        if meta is None:  # VoTT: metadata file missing -> empty regions
            meta = {"asset": asset, "regions": [], "version": VOTT_VERSION}
        meta = copy.deepcopy(meta)
        meta["asset"]["name"] += ".jpg"
        result.append(meta)
    result.reverse()
    return result


def export_vott_json(
    project: VottProject,
    include_images: bool = True,
    video_paths: dict[str, Path] | None = None,
    reader_factory: Callable[[Path], FrameReader] = FrameReader,
) -> Path:
    """Export the project; ``video_paths`` overrides where a video (by asset id) is on disk."""
    video_paths = video_paths or {}
    assets = tagged_metadata(project)
    out_dir = project.folder / EXPORT_DIR
    out_dir.mkdir(parents=True, exist_ok=True)

    if include_images:
        by_video: dict[str, list[dict]] = {}
        for meta in assets:
            by_video.setdefault(meta["asset"]["parent"]["id"], []).append(meta)
        for video_id, metas in by_video.items():
            parent = metas[0]["asset"]["parent"]
            path = Path(video_paths.get(video_id) or file_uri_to_path(parent["path"]))
            if not path.is_file():
                raise ExportError(f"video not found: {parent['name']} (expected at {path})")
            with reader_factory(path) as reader:
                for meta in sorted(metas, key=lambda m: m["asset"]["timestamp"]):
                    jpeg = encode_jpeg(reader.frame_at(meta["asset"]["timestamp"]))
                    (out_dir / meta["asset"]["name"]).write_bytes(jpeg)

    export = {}
    for key, value in project.data.items():
        if key in _DROPPED_KEYS:
            continue
        export[key] = {m["asset"]["id"]: m for m in assets} if key == "assets" else value
    out = out_dir / f"{re.sub(r'\s', '-', project.name)}-export.json"
    write_json(out, export)
    return out
