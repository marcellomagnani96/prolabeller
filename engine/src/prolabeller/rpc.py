"""Engine process for the Electron app: newline-delimited JSON-RPC over stdin/stdout.

Request:  {"id": 1, "method": "open_project", "params": {"folder": "..."}}
Response: {"id": 1, "result": {...}}  or  {"id": 1, "error": {"message": "...", "code": "..."}}
Error codes: ``project_changed`` (another program saved the project: call reload_project).

stdout carries only protocol messages; logs go to stderr. No network sockets.
"""

import base64
import json
import logging
import sys
import traceback
from pathlib import Path

from . import __version__
from .labels import MasterError, apply_master, master_changes, read_master_xlsx
from .sidecar import Sidecar
from .video.frames import FrameReader, encode_jpeg, probe
from .vott.edit import set_frame_regions
from .vott.export import ExportError, export_vott_json
from .vott.ids import file_uri_to_path, make_frame_asset, snap_timestamp
from .vott.project import ProjectChangedError, ProjectError, VottProject, create_project, load_project

log = logging.getLogger("prolabeller")

VIDEO_EXTENSIONS = {".mp4", ".mov", ".m4v", ".avi", ".mkv", ".webm"}
DISPLAY_JPEG_QUALITY = 90


class RpcError(Exception):
    pass


class Session:
    """State of the engine: the open project, where its videos are, open video readers."""

    def __init__(self):
        self.project: VottProject | None = None
        self.sidecar: Sidecar | None = None
        self.video_paths: dict[str, Path] = {}  # video asset id -> file on this machine
        self.readers: dict[str, FrameReader] = {}
        self.durations: dict[str, float] = {}

    # --- helpers -------------------------------------------------------------
    def _require_project(self) -> VottProject:
        if self.project is None:
            raise RpcError("no project open")
        return self.project

    def _set_project(self, project: VottProject) -> None:
        for r in self.readers.values():
            r.close()
        self.project, self.readers, self.durations = project, {}, {}
        self.video_paths = {v["id"]: file_uri_to_path(v["path"]) for v in project.videos()}
        self.sidecar = Sidecar.load(project.folder, project.name)

    def _frame_info(self, frame: dict) -> dict:
        return {"id": frame["id"], "timestamp": frame["timestamp"], "state": frame["state"],
                "regions": self.project.regions(frame["id"])}

    def _reader(self, video_id: str) -> FrameReader:
        path = self.video_paths.get(video_id)
        if path is None:
            raise RpcError(f"unknown video {video_id}")
        if not path.is_file():
            raise RpcError(f"video file not found: {path}")
        if video_id not in self.readers:
            self.readers[video_id] = FrameReader(path)
        return self.readers[video_id]

    def summary(self) -> dict:
        p = self._require_project()
        videos = []
        for v in p.videos():
            path = self.video_paths[v["id"]]
            exists = path.is_file()
            if exists and v["id"] not in self.durations:
                self.durations[v["id"]] = probe(path).duration
            videos.append({
                "id": v["id"], "name": v["name"], "path": str(path), "exists": exists,
                "width": v["size"]["width"], "height": v["size"]["height"],
                "duration": self.durations.get(v["id"]),
            })
        frames = {v["id"]: [self._frame_info(f) for f in p.frames(v["id"])] for v in p.videos()}
        return {"name": p.name, "folder": str(p.folder), "fps": p.fps, "tags": p.tags,
                "security_token": p.data.get("securityToken"),
                "approach": self.sidecar.approach, "master": self.sidecar.master,
                "videos": videos, "frames": frames}

    # --- methods ------------------------------------------------------------
    def ping(self) -> dict:
        return {"engine": "prolabeller", "version": __version__}

    def open_project(self, folder: str) -> dict:
        self._set_project(load_project(Path(folder)))
        return self.summary()

    def create_project(self, name: str, source_dir: str, target_dir: str, fps: int = 15,
                       approach: str | None = None, master: dict | None = None) -> dict:
        src = Path(source_dir)
        files = sorted(p for p in src.iterdir() if p.suffix.lower() in VIDEO_EXTENSIONS) if src.is_dir() else []
        if not files:
            raise RpcError(f"no video files in {src}")
        videos = []
        for f in files:
            info = probe(f)
            videos.append((f, info.width, info.height))
        if approach and (not master or approach not in master["approaches"]):
            raise RpcError(f"approach {approach!r} not in the label master")
        project, token = create_project(name, src, Path(target_dir), videos, fps=fps)
        self._set_project(project)
        if approach:
            self._apply_approach(approach, master)
        return {"summary": self.summary(), "token": token}

    def _apply_approach(self, approach: str, master: dict) -> dict:
        p = self._require_project()
        p.check_unchanged()
        report = apply_master(p, master, approach)
        p.save_vott()
        self.sidecar.approach = approach
        self.sidecar.master = {"name": master["name"], "version": master["version"], "source": master.get("source")}
        self.sidecar.save()
        return report

    def reload_project(self) -> dict:
        p = self._require_project()
        relinks = dict(self.video_paths)
        self._set_project(load_project(p.folder))
        self.video_paths.update({k: v for k, v in relinks.items() if k in self.video_paths})
        return self.summary()

    def import_master(self, path: str) -> dict:
        return read_master_xlsx(Path(path))

    def preview_master(self, approach: str, master: dict) -> dict:
        """What set_project_approach would change, without changing anything (for the "master updated" prompt)."""
        return master_changes(self._require_project().tags, master, approach)

    def set_project_approach(self, approach: str, master: dict) -> dict:
        report = self._apply_approach(approach, master)
        return {"summary": self.summary(), "report": report}

    def add_tag(self, name: str, color: str) -> dict:
        p = self._require_project()
        name = name.strip()
        if not name:
            raise RpcError("tag name is empty")
        if any(t["name"] == name for t in p.tags):
            raise RpcError(f"tag {name!r} already exists")
        p.check_unchanged()
        p.tags.append({"name": name, "color": color})
        p.save_vott()
        return self.summary()

    def set_frame_regions(self, video_id: str, t: float, regions: list[dict], annotator: str = "",
                          provenance: dict | None = None, stats: dict | None = None) -> dict:
        p = self._require_project()
        if video_id not in p.data["assets"]:
            raise RpcError(f"unknown video {video_id}")
        frame_id = make_frame_asset(p.data["assets"][video_id], snap_timestamp(t, p.fps), p.fps)["id"]
        old = [dict(r) for r in p.regions(frame_id)]
        frame_id = set_frame_regions(p, video_id, t, regions)
        self.sidecar.record_frame(frame_id, old=old, new=regions, annotator=annotator,
                                  provenance=provenance or {}, stats=stats)
        self.sidecar.save()
        return {"frame": self._frame_info(p.data["assets"][frame_id]),
                "video_state": p.data["assets"][video_id]["state"]}

    def project_summary(self) -> dict:
        return self.summary()

    def relink_video(self, video_id: str, path: str) -> dict:
        self._require_project()
        if video_id not in self.video_paths:
            raise RpcError(f"unknown video {video_id}")
        if not Path(path).is_file():
            raise RpcError(f"not a file: {path}")
        if video_id in self.readers:
            self.readers.pop(video_id).close()
        self.durations.pop(video_id, None)
        self.video_paths[video_id] = Path(path)
        return self.summary()

    def get_frame(self, video_id: str, t: float) -> dict:
        p = self._require_project()
        ts = snap_timestamp(t, p.fps)
        rgb = self._reader(video_id).frame_at(ts)
        jpeg = encode_jpeg(rgb, quality=DISPLAY_JPEG_QUALITY)
        return {"t": ts, "width": rgb.shape[1], "height": rgb.shape[0],
                "jpeg_b64": base64.b64encode(jpeg).decode("ascii")}

    def export(self) -> dict:
        p = self._require_project()
        r = export_vott_json(p, video_paths=self.video_paths)
        return {"path": str(r.json_path), "count": r.count, "previous": str(r.previous) if r.previous else None}


METHODS = {"ping", "open_project", "create_project", "project_summary", "relink_video", "get_frame", "export",
           "reload_project", "import_master", "preview_master", "set_project_approach", "set_frame_regions", "add_tag"}
# Errors whose message is meant for the user as is (no exception class name in front).
_USER_ERRORS = (RpcError, ProjectError, MasterError, ExportError, ValueError)


def handle(session: Session, request: dict) -> dict:
    rid = request.get("id")
    method = request.get("method")
    try:
        if method not in METHODS:
            raise RpcError(f"unknown method {method!r}")
        result = getattr(session, method)(**(request.get("params") or {}))
        return {"id": rid, "result": result}
    except Exception as e:  # report every failure to the UI, never crash the engine
        log.error("%s failed: %s\n%s", method, e, traceback.format_exc())
        error = {"message": str(e) if isinstance(e, _USER_ERRORS) else f"{type(e).__name__}: {e}"}
        if isinstance(e, ProjectChangedError):
            error["code"] = "project_changed"
        return {"id": rid, "error": error}


def main() -> None:
    logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="[engine] %(levelname)s %(message)s")
    session = Session()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except json.JSONDecodeError as e:
            response = {"id": None, "error": {"message": f"invalid JSON: {e}"}}
        else:
            response = handle(session, request)
        sys.stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
