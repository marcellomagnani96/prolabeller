"""A VoTT project folder: ``<name>.vott`` plus one ``<assetId>-asset.json`` per tagged frame.

The JSON is kept as plain dicts, exactly as read from disk, so that saving an
unchanged project rewrites the very same bytes and fields we do not know about
survive untouched.

Another program (VoTT) may edit the same folder. Every file we read is stamped
(mtime, size); before writing a file we check it is still the version we read,
otherwise we raise :class:`ProjectChangedError` instead of overwriting.
"""

import random
import string
from dataclasses import dataclass, field
from pathlib import Path

from ..jsonio import read_json, write_json
from .crypto import encrypt_object, generate_key
from .ids import ASSET_TYPE_VIDEO, ASSET_TYPE_VIDEO_FRAME, make_video_asset

VOTT_VERSION = "2.2.0"
ASSET_SUFFIX = "-asset.json"


class ProjectError(Exception):
    pass


class ProjectChangedError(ProjectError):
    """A project file changed on disk since we read it (e.g. saved by VoTT): reload first."""


def _stamp(path: Path) -> tuple[int, int] | None:
    try:
        st = path.stat()
    except FileNotFoundError:
        return None
    return (st.st_mtime_ns, st.st_size)


@dataclass
class VottProject:
    folder: Path
    data: dict  # content of the .vott file
    metadata: dict[str, dict] = field(default_factory=dict)  # asset id -> content of <id>-asset.json
    _stamps: dict[Path, tuple[int, int] | None] = field(default_factory=dict, repr=False)

    @property
    def name(self) -> str:
        return self.data["name"]

    @property
    def fps(self) -> int:
        return self.data["videoSettings"]["frameExtractionRate"]

    @property
    def tags(self) -> list[dict]:
        return self.data["tags"]

    @property
    def vott_path(self) -> Path:
        return self.folder / f"{self.name}.vott"

    def videos(self) -> list[dict]:
        return [a for a in self.data["assets"].values() if a["type"] == ASSET_TYPE_VIDEO]

    def frames(self, video_id: str) -> list[dict]:
        """Frame assets of a video known to the project, sorted by time."""
        frames = [
            a for a in self.data["assets"].values()
            if a["type"] == ASSET_TYPE_VIDEO_FRAME and a["parent"]["id"] == video_id
        ]
        return sorted(frames, key=lambda a: a["timestamp"])

    def regions(self, asset_id: str) -> list[dict]:
        meta = self.metadata.get(asset_id)
        return meta["regions"] if meta else []

    def metadata_path(self, asset_id: str) -> Path:
        return self.folder / f"{asset_id}{ASSET_SUFFIX}"

    def _check_unchanged(self, path: Path) -> None:
        current = _stamp(path)
        expected = self._stamps.get(path)
        if current != expected:
            raise ProjectChangedError(
                f"{path.name} was modified by another program (VoTT?) since ProLabeller read it. Reload the project."
            )

    def _write(self, path: Path, obj: dict) -> None:
        self._check_unchanged(path)
        write_json(path, obj)
        self._stamps[path] = _stamp(path)

    def check_unchanged(self, asset_ids: list[str] = ()) -> None:
        """Raise ProjectChangedError if the .vott or these metadata files changed on disk."""
        self._check_unchanged(self.vott_path)
        for asset_id in asset_ids:
            self._check_unchanged(self.metadata_path(asset_id))

    def save_vott(self) -> None:
        self.folder.mkdir(parents=True, exist_ok=True)
        self._write(self.vott_path, self.data)

    def save_metadata(self, asset_id: str) -> None:
        self._write(self.metadata_path(asset_id), self.metadata[asset_id])

    def save(self) -> None:
        self.save_vott()
        for asset_id in self.metadata:
            self.save_metadata(asset_id)

    def reload(self) -> None:
        """Re-read everything from disk (after another program changed the project)."""
        fresh = load_project(self.folder)
        self.data, self.metadata, self._stamps = fresh.data, fresh.metadata, fresh._stamps


def load_project(folder: Path) -> VottProject:
    folder = Path(folder)
    candidates = sorted(folder.glob("*.vott"))
    if len(candidates) != 1:
        raise ProjectError(f"expected exactly one .vott file in {folder}, found {len(candidates)}")
    data = read_json(candidates[0])
    if candidates[0].stem != data.get("name"):
        raise ProjectError(f"{candidates[0].name}: project name is {data.get('name')!r}")
    stamps = {candidates[0]: _stamp(candidates[0])}
    metadata = {}
    for path in sorted(folder.glob(f"*{ASSET_SUFFIX}")):
        meta = read_json(path)
        metadata[meta["asset"]["id"]] = meta
        stamps[path] = _stamp(path)
    return VottProject(folder=folder, data=data, metadata=metadata, _stamps=stamps)


def _short_id(n: int = 10) -> str:
    """Like the ``shortid`` package VoTT uses for project and connection ids."""
    return "".join(random.choices(string.ascii_letters + string.digits + "_-", k=n))


def _connection(name: str, folder: Path, key: str) -> dict:
    return {
        "name": name,
        "providerType": "localFileSystemProxy",
        "providerOptions": {"encrypted": encrypt_object({"folderPath": str(folder)}, key)},
        "id": _short_id(),
    }


def create_project(
    name: str,
    source_dir: Path,
    target_dir: Path,
    videos: list[tuple[Path, int, int]],
    fps: int = 15,
    tags: list[tuple[str, str]] = (),
) -> tuple[VottProject, dict]:
    """Create a new VoTT project for the videos (path, width, height) found in ``source_dir``.

    Returns the project and its security token ``{"name", "key"}``: VoTT needs that
    token in its settings to open the project.
    """
    target_dir = Path(target_dir)
    if (target_dir / f"{name}.vott").exists():
        raise ProjectError(f"{name}.vott already exists in {target_dir}")
    token = {"name": f"{name} Token", "key": generate_key()}
    assets = {}
    for path, width, height in sorted(videos, key=lambda v: Path(v[0]).name):
        asset = make_video_asset(Path(path), width, height)
        assets[asset["id"]] = asset
    data = {
        "name": name,
        "securityToken": token["name"],
        "sourceConnection": _connection(name, Path(source_dir), token["key"]),
        "targetConnection": _connection(name, target_dir, token["key"]),
        "videoSettings": {"frameExtractionRate": fps},
        "tags": [{"name": n, "color": c} for n, c in tags],
        "id": _short_id(),
        "activeLearningSettings": {"autoDetect": False, "predictTag": True, "modelPathType": "coco"},
        "exportFormat": {
            "providerType": "vottJson",
            "providerOptions": {"encrypted": encrypt_object({"assetState": "tagged", "includeImages": True},
                                                            token["key"])},
        },
        "version": VOTT_VERSION,
        "lastVisitedAssetId": next(iter(assets), ""),
        "assets": assets,
    }
    project = VottProject(folder=target_dir, data=data)
    project.save()
    return project, token
