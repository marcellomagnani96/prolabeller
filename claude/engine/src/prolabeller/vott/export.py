"""VoTT JSON export ("Only tagged assets"), identical to VoTT's ``vottJson`` provider.

Writes ``<project folder>/vott-json-export/<name>-export.json`` and one JPEG per
tagged frame. See docs/vott-format.md for every rule reproduced here.

An existing export is never overwritten: it is renamed to
``vott-json-export.previous-<timestamp>`` first (it may be the original VoTT export).
"""

import copy
import re
from datetime import datetime
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from ..jsonio import write_json
from ..video.frames import FrameReader, encode_jpeg
from .ids import ASSET_TYPE_VIDEO, STATE_TAGGED, file_uri_to_path
from .project import VOTT_VERSION, VottProject

EXPORT_DIR = "vott-json-export"
_DROPPED_KEYS = ("sourceConnection", "targetConnection", "exportFormat")


class ExportError(Exception):
    pass


@dataclass(frozen=True)
class ExportResult:
    json_path: Path
    count: int  # tagged frames exported
    previous: Path | None  # where the export that was there before has been moved


def tagged_metadata(project: VottProject, exclude: frozenset[str] | set[str] = frozenset()) -> list[dict]:
    """Metadata of every tagged frame as VoTT's export lists it.

    Order is the *reverse* of the ``.vott`` assets map: VoTT's ``mapAsync``
    (src/common/extensions/array.ts) takes items with ``Array.pop()``.
    """
    result = []
    for asset in project.data["assets"].values():
        if asset["type"] == ASSET_TYPE_VIDEO or asset["state"] != STATE_TAGGED:
            continue
        if asset["id"] in exclude:  # e.g. propagated frames not reviewed, with "save reviewed only"
            continue
        meta = project.metadata.get(asset["id"])
        if meta is None:  # VoTT: metadata file missing -> empty regions
            meta = {"asset": asset, "regions": [], "version": VOTT_VERSION}
        meta = copy.deepcopy(meta)
        meta["asset"]["name"] += ".jpg"
        result.append(meta)
    result.reverse()
    return result


def backup_previous_export(folder: Path) -> Path | None:
    """Move an existing, non-empty export folder aside (never deletes). Returns the new name."""
    out_dir = Path(folder) / EXPORT_DIR
    if not out_dir.is_dir() or not any(out_dir.iterdir()):
        return None
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = out_dir.with_name(f"{EXPORT_DIR}.previous-{stamp}")
    n = 2
    while backup.exists():
        backup = out_dir.with_name(f"{EXPORT_DIR}.previous-{stamp}-{n}")
        n += 1
    out_dir.rename(backup)
    return backup


def _video_files(assets: list[dict], video_paths: dict[str, Path]) -> dict[str, tuple[Path, list[dict]]]:
    """Group frames by video and check every video is on disk *before* touching anything."""
    groups: dict[str, tuple[Path, list[dict]]] = {}
    for meta in assets:
        parent = meta["asset"]["parent"]
        if parent["id"] not in groups:
            path = Path(video_paths.get(parent["id"]) or file_uri_to_path(parent["path"]))
            if not path.is_file():
                raise ExportError(f"video not found: {parent['name']} (expected at {path})")
            groups[parent["id"]] = (path, [])
        groups[parent["id"]][1].append(meta)
    return groups


def export_vott_json(
    project: VottProject,
    include_images: bool = True,
    video_paths: dict[str, Path] | None = None,
    reader_factory: Callable[[Path], FrameReader] = FrameReader,
    exclude: frozenset[str] | set[str] = frozenset(),
) -> ExportResult:
    """Export the project; ``video_paths`` overrides where a video (by asset id) is on disk."""
    assets = tagged_metadata(project, exclude)
    videos = _video_files(assets, video_paths or {}) if include_images else {}
    previous = backup_previous_export(project.folder)
    out_dir = project.folder / EXPORT_DIR
    out_dir.mkdir(parents=True)

    for path, metas in videos.values():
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
    return ExportResult(out, len(assets), previous)
