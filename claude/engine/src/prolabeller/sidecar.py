"""ProLabeller's own metadata, next to the VoTT files: ``<project name>.prolabeller.json``.

VoTT ignores this file. It holds what VoTT has no place for:
- project settings: surgical approach, label master used;
- provenance of every region: who drew it, with which tool, copied from where, edited later;
- a light time log: aggregated per frame and annotator (never raw events), so it stays small.
It is not part of the export unless explicitly requested.
"""

from datetime import datetime, timezone
from pathlib import Path

from .jsonio import read_json, write_json

SIDECAR_FORMAT = "prolabeller-sidecar/1"
SIDECAR_SUFFIX = ".prolabeller.json"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _shape(region: dict) -> tuple:
    return (tuple(region.get("tags", [])), tuple((p["x"], p["y"]) for p in region.get("points", [])))


class Sidecar:
    def __init__(self, path: Path, data: dict):
        self.path = path
        self.data = data

    @classmethod
    def load(cls, folder: Path, project_name: str) -> "Sidecar":
        path = Path(folder) / f"{project_name}{SIDECAR_SUFFIX}"
        data = read_json(path) if path.exists() else {}
        base = {"format": SIDECAR_FORMAT, "approach": None, "master": None, "annotators": [],
                "regions": {}, "frames": {}}
        return cls(path, {**base, **data})

    def save(self) -> None:
        write_json(self.path, self.data)

    # --- project settings ----------------------------------------------------
    @property
    def approach(self) -> str | None:
        return self.data["approach"]

    @approach.setter
    def approach(self, value: str | None) -> None:
        self.data["approach"] = value

    @property
    def master(self) -> dict | None:
        return self.data["master"]

    @master.setter
    def master(self, value: dict | None) -> None:
        self.data["master"] = value

    # --- provenance + log ----------------------------------------------------
    def record_frame(
        self,
        frame_id: str,
        old: list[dict],
        new: list[dict],
        annotator: str,
        provenance: dict[str, dict],
        stats: dict | None = None,
    ) -> None:
        """Update provenance after the regions of a frame changed from ``old`` to ``new``."""
        if annotator and annotator not in self.data["annotators"]:
            self.data["annotators"].append(annotator)
        regions = self.data["regions"]
        old_by_id = {r["id"]: r for r in old}
        new_ids = {r["id"] for r in new}
        for r in new:
            entry = regions.get(r["id"])
            if entry is None:
                came_from_vott = r["id"] in old_by_id  # existed before, drawn outside ProLabeller
                info = provenance.get(r["id"], {})
                entry = regions[r["id"]] = {
                    "frame": frame_id,
                    "by": None if came_from_vott else annotator,
                    "tool": "vott" if came_from_vott else info.get("tool", "polygon"),
                    "created": None if came_from_vott else _now(),
                    "copied_from": info.get("copied_from"),
                    "edited": False,
                    "edited_by": [],
                }
                if info.get("seed"):
                    entry["seed"] = info["seed"]
            entry.pop("deleted", None)  # restored (undo of a delete)
            entry.pop("deleted_by", None)
            if r["id"] in old_by_id and _shape(old_by_id[r["id"]]) != _shape(r):
                entry["edited"] = True
                if annotator and annotator not in entry["edited_by"]:
                    entry["edited_by"].append(annotator)
        for rid in old_by_id.keys() - new_ids:
            regions.setdefault(rid, {"frame": frame_id, "by": None, "tool": "vott", "created": None,
                                     "copied_from": None, "edited": False, "edited_by": []})
            regions[rid]["deleted"] = _now()
            regions[rid]["deleted_by"] = annotator

        if stats is not None or annotator:
            per = self.data["frames"].setdefault(frame_id, {}).setdefault(
                annotator, {"active_ms": 0, "vertices": 0, "saves": 0})
            for key in ("active_ms", "vertices"):
                per[key] += int((stats or {}).get(key, 0))
            per["saves"] += 1
