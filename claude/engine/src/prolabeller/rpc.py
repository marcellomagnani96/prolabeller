"""Engine process for the Electron app: newline-delimited JSON-RPC over stdin/stdout.

Request:  {"id": 1, "method": "open_project", "params": {"folder": "..."}}
Response: {"id": 1, "result": {...}}  or  {"id": 1, "error": {"message": "...", "code": "..."}}
Error codes: ``project_changed`` (another program saved the project: call reload_project).

Slow methods (seed_prepare, seed_sam, propagate_start) reply later, possibly after newer requests: match replies by id.

stdout carries only protocol messages (main() sends anything else, even a library's stray print, to stderr);
logs go to stderr. No network sockets.
"""

import base64
import copy
import json
import logging
import os
import sys
import threading
import time
import traceback
from concurrent.futures import Future
from pathlib import Path

from . import __version__
from .labels import MasterError, apply_master, master_changes, master_with_color, read_master, write_master_template, write_master_xlsx
from .seed.grow import TOLERANCE_MAX, TOLERANCE_MIN, grow
from .seed.masks import mask_to_polygons
from .seed.plan import PlanError, Stretch, frame_count, longest, plan_add, plan_from_frame, plan_interval, plan_promote
from .seed.propagate import Cancelled, run as run_propagation
from .seed.sam import SeedError
from .seed.service import SeedService
from .sidecar import Sidecar
from .video.frames import FrameReader, encode_jpeg, grid, probe
from .vott.edit import make_region, new_region_id, set_frame_regions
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
        self.seed = SeedService()
        self._last_rgb: tuple[str, float, object] | None = None  # (video id, t, RGB) of the last decoded frame
        self._pending: dict[str, dict] = {}  # run id -> computed propagation, not applied yet
        self._undo: dict[str, tuple[str, list]] = {}  # run id -> (video id, frames as they were before applying)

    # --- helpers -------------------------------------------------------------
    def _require_project(self) -> VottProject:
        if self.project is None:
            raise RpcError("no project open")
        return self.project

    def _set_project(self, project: VottProject) -> None:
        for r in self.readers.values():
            r.close()
        self.project, self.readers, self.durations = project, {}, {}
        self._last_rgb = None
        self._pending, self._undo = {}, {}
        self.video_paths = {v["id"]: file_uri_to_path(v["path"]) for v in project.videos()}
        self.sidecar = Sidecar.load(project.folder, project.name)

    def _frame_info(self, frame: dict) -> dict:
        return {"id": frame["id"], "timestamp": frame["timestamp"], "state": frame["state"],
                "regions": self.project.regions(frame["id"]), "review": self.sidecar.review(frame["id"])}

    def _reader(self, video_id: str) -> FrameReader:
        path = self.video_paths.get(video_id)
        if path is None:
            raise RpcError(f"unknown video {video_id}")
        if not path.is_file():
            raise RpcError(f"video file not found: {path}")
        if video_id not in self.readers:
            self.readers[video_id] = FrameReader(path)
        return self.readers[video_id]

    def _rgb(self, video_id: str, t: float):
        """The decoded frame; the same frame asked twice in a row (view, then seed) is decoded once."""
        p = self._require_project()
        ts = snap_timestamp(t, p.fps)
        if self._last_rgb and self._last_rgb[:2] == (video_id, ts):
            return ts, self._last_rgb[2]
        rgb = self._reader(video_id).frame_at(ts)
        self._last_rgb = (video_id, ts, rgb)
        return ts, rgb

    def _seed_frame(self, video_id: str, t: float):
        """(key, rgb, scale video→frame pixels, video size) for the seed tools."""
        p = self._require_project()
        if video_id not in p.data["assets"]:
            raise RpcError(f"unknown video {video_id}")
        ts, rgb = self._rgb(video_id, t)
        size = p.data["assets"][video_id]["size"]
        vw, vh = size["width"], size["height"]
        return f"{video_id}@{float(ts)}", rgb, (rgb.shape[1] / vw, rgb.shape[0] / vh), (vw, vh)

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
                "export_unreviewed": self.sidecar.data["export_unreviewed"],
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
        return read_master(Path(path))

    def recolor_master(self, master: dict, approach: str, acronym: str, color: str) -> dict:
        return master_with_color(master, approach, acronym, color)

    def save_master_xlsx(self, master: dict, path: str) -> dict:
        write_master_xlsx(master, Path(path))
        return {"path": path}

    def write_master_template(self, path: str) -> dict:
        write_master_template(Path(path))
        return {"path": path}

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

    def _write_frame(self, video_id: str, t: float, regions: list[dict], annotator: str,
                     provenance: dict, stats: dict | None) -> tuple[str, list[dict]]:
        """Write one frame (VoTT files + region provenance); the caller saves the sidecar."""
        p = self._require_project()
        if video_id not in p.data["assets"]:
            raise RpcError(f"unknown video {video_id}")
        frame_id = make_frame_asset(p.data["assets"][video_id], snap_timestamp(t, p.fps), p.fps)["id"]
        old = [dict(r) for r in p.regions(frame_id)]
        frame_id = set_frame_regions(p, video_id, t, regions)
        self.sidecar.record_frame(frame_id, old=old, new=regions, annotator=annotator,
                                  provenance=provenance or {}, stats=stats)
        return frame_id, old

    def set_frame_regions(self, video_id: str, t: float, regions: list[dict], annotator: str = "",
                          provenance: dict | None = None, stats: dict | None = None) -> dict:
        frame_id, old = self._write_frame(video_id, t, regions, annotator, provenance or {}, stats)
        review = self.sidecar.review(frame_id)
        if review and review["state"] != "corrected" and old != regions:
            self.sidecar.set_review_state(frame_id, "corrected", annotator)  # hand edit of a propagated frame
        self.sidecar.save()
        p = self.project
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
        self._last_rgb = None
        self.video_paths[video_id] = Path(path)
        return self.summary()

    def get_frame(self, video_id: str, t: float) -> dict:
        ts, rgb = self._rgb(video_id, t)
        jpeg = encode_jpeg(rgb, quality=DISPLAY_JPEG_QUALITY)
        return {"t": ts, "width": rgb.shape[1], "height": rgb.shape[0],
                "jpeg_b64": base64.b64encode(jpeg).decode("ascii")}

    def export(self, include_unreviewed: bool | None = None) -> dict:
        p = self._require_project()
        if include_unreviewed is None:
            include_unreviewed = self.sidecar.data["export_unreviewed"]
        else:
            self.sidecar.data["export_unreviewed"] = bool(include_unreviewed)
            self.sidecar.save()
        exclude = set() if include_unreviewed else self.sidecar.unreviewed()
        r = export_vott_json(p, video_paths=self.video_paths, exclude=exclude)
        return {"path": str(r.json_path), "count": r.count, "previous": str(r.previous) if r.previous else None,
                "excluded": len(exclude)}

    # --- seed tools (M2) -----------------------------------------------------
    def seed_status(self) -> dict:
        return self.seed.status()

    def seed_configure(self, size: str) -> dict:
        return self.seed.configure(size)

    def seed_prepare(self, video_id: str, t: float) -> Future:
        key, rgb, _, _ = self._seed_frame(video_id, t)
        return self.seed.prepare(key, rgb)

    def seed_sam(self, video_id: str, t: float, points: list, labels: list, box: list | None = None,
                 detail: int = 30) -> Future:
        key, rgb, (sx, sy), size = self._seed_frame(video_id, t)
        pts = [[float(x) * sx, float(y) * sy] for x, y in points]
        bx = [float(box[0]) * sx, float(box[1]) * sy, float(box[2]) * sx, float(box[3]) * sy] if box else None
        return self.seed.sam(key, rgb, pts, [int(v) for v in labels], bx, int(detail), size)

    def seed_grow(self, video_id: str, t: float, seed: list, tolerance: float, detail: int = 30) -> dict:
        _, rgb, (sx, sy), size = self._seed_frame(video_id, t)
        tolerance = min(max(float(tolerance), TOLERANCE_MIN), TOLERANCE_MAX)  # the engine does not trust the UI
        mask = grow(rgb, (float(seed[0]) * sx, float(seed[1]) * sy), tolerance)
        return {"polygons": mask_to_polygons(mask, int(detail), size)}

    # --- propagation (M3) ----------------------------------------------------
    def _fps_index(self, t: float) -> int:
        return round(float(t) * self.project.fps)

    def _grid_t(self, index: int) -> float:
        return snap_timestamp(index / self.project.fps, self.project.fps)

    def _frame_id(self, video_id: str, index: int) -> str:
        p = self.project
        return make_frame_asset(p.data["assets"][video_id], self._grid_t(index), p.fps)["id"]

    def _total(self, video_id: str) -> int:
        if video_id not in self.durations:
            self.durations[video_id] = probe(self.video_paths[video_id]).duration
        return len(grid(self.durations[video_id], self.project.fps))

    def _anchors(self, video_id: str) -> dict[int, list[dict]]:
        """The user's frames: never propagated and with regions, or propagated and then accepted/corrected.

        An accepted or corrected frame is the user's even with no regions ("nothing here" was checked): it is
        never written, and as an end of a stretch it gives no structure to follow.
        """
        out = {}
        for f in self.project.frames(video_id):
            regions = self.project.regions(f["id"])
            review = self.sidecar.review(f["id"])
            if (review is None and regions) or (review is not None and review["state"] in ("accepted", "corrected")):
                out[self._fps_index(f["timestamp"])] = regions
        return out

    def _open_frames(self, video_id: str) -> set[int]:
        return {self._fps_index(f["timestamp"]) for f in self.project.frames(video_id)
                if (r := self.sidecar.review(f["id"])) and r["state"] in ("todo", "rejected")}

    def _stretches(self, video_id: str, mode: str, t=None, direction: int = 1, n: int = 10, t_start=None, t_end=None):
        p = self._require_project()
        if video_id not in p.data["assets"]:
            raise RpcError(f"unknown video {video_id}")
        anchors = self._anchors(video_id)
        promoted = None
        if mode == "frame":
            stretches = plan_from_frame(set(anchors), self._fps_index(t), 1 if direction > 0 else -1,
                                        max(1, min(int(n), 100)), self._total(video_id))
        elif mode == "add":
            stretches = plan_add(set(anchors), self._fps_index(t), 1 if direction > 0 else -1,
                                 max(1, min(int(n), 100)), self._total(video_id))
        elif mode == "interval":
            stretches = plan_interval(set(anchors), self._fps_index(t_start), self._fps_index(t_end))
        elif mode == "promote":
            promoted = self._fps_index(t)
            regions = p.regions(self._frame_id(video_id, promoted)) if self._frame_id(video_id, promoted) in p.data["assets"] else []
            if not regions:
                raise PlanError("Promote needs at least one region on this frame.")
            anchors[promoted] = regions
            stretches = plan_promote(set(anchors), self._open_frames(video_id) - {promoted}, promoted)
        else:
            raise RpcError(f"unknown propagation mode {mode!r}")
        return stretches, anchors, promoted

    @staticmethod
    def _used_anchors(stretches: list[Stretch]) -> set[int]:
        return {a for s in stretches for a in (s.left, s.right) if a is not None}

    def propagate_plan(self, video_id: str, mode: str, **kw) -> dict:
        stretches, anchors, _ = self._stretches(video_id, mode, **kw)
        tags = sorted({r["tags"][0] for a in self._used_anchors(stretches) for r in anchors[a] if r.get("tags")})
        out = {"frames": frame_count(stretches), "longest": longest(stretches), "tags": tags,
               "stretches": [[self._grid_t(s.frames[0]), self._grid_t(s.frames[-1])] for s in stretches]}
        if mode == "add":  # ticked at first: the structures the frame next to the start does not have yet
            s = stretches[0]
            fid = self._frame_id(video_id, s.frames[0] if s.left is not None else s.frames[-1])
            have = {g["tags"][0] for g in self.project.regions(fid) if g.get("tags")} if fid in self.project.data["assets"] else set()
            out["missing"] = [t for t in tags if t not in have]
        return out

    def propagate_start(self, video_id: str, mode: str, tags: list[str], detail: int = 30, **kw) -> Future:
        stretches, anchors, promoted = self._stretches(video_id, mode, **kw)
        used = {a: anchors[a] for a in self._used_anchors(stretches)}
        path = self.video_paths[video_id]
        if not path.is_file():
            raise RpcError(f"video file not found: {path}")
        size = self.project.data["assets"][video_id]["size"]
        video_size = (size["width"], size["height"])
        fps = self.project.fps
        plan = {k: kw[k] for k in ("t", "direction", "n", "t_start", "t_end") if k in kw}  # for the run log
        pending = self._pending  # a run that ends after the project was replaced lands in the old dict: dropped

        def work(tracker, progress, should_stop):
            t0 = time.perf_counter()
            reader = FrameReader(path)  # the worker's own reader: FrameReader is not thread-safe
            try:
                frames = run_propagation(tracker, lambda i: reader.frame_at(snap_timestamp(i / fps, fps)), stretches,
                                         used, set(tags), int(detail), video_size, progress, should_stop)
            except Cancelled:
                return {"cancelled": True}
            finally:
                reader.close()
            run_id = new_region_id()
            ms = round((time.perf_counter() - t0) * 1000)
            pending[run_id] = {"video_id": video_id, "frames": frames, "mode": mode, "tags": sorted(tags),
                               "promoted": promoted, "model": tracker.size, "device": tracker.device, "ms": ms,
                               "plan": plan}
            return {"run_id": run_id, "frames": len(frames), "suspicious": sum(1 for f in frames if f.reason), "ms": ms}

        return self.seed.propagate(work)

    def propagate_apply(self, run_id: str, annotator: str = "") -> dict:
        run = self._pending.pop(run_id, None)
        if run is None:
            raise RpcError("This propagation is no longer available: run it again.")
        vid = run["video_id"]
        anchors = self._anchors(vid)
        add = run["mode"] == "add"
        # a frame that became one of the user's while SAM was working is never overwritten
        # (in "add" mode nothing is overwritten anywhere: only structures a frame lacks are added)
        frames = run["frames"] if add else [r for r in run["frames"] if r.index not in anchors]
        try:  # before touching anything: if VoTT saved the project, nothing is written and the run stays available
            self.project.check_unchanged([self._frame_id(vid, r.index) for r in frames] + [vid])
        except ProjectChangedError:
            self._pending[run_id] = run
            raise
        snapshot = []  # (frame id, t, regions before, review before), in the order written
        written = suspicious = 0
        done = False
        try:
            if run["promoted"] is not None:
                fid = self._frame_id(vid, run["promoted"])
                review = self.sidecar.review(fid)
                if review and review["state"] in ("todo", "rejected"):
                    snapshot.append((fid, self._grid_t(run["promoted"]), None, copy.deepcopy(review)))
                    self.sidecar.set_review_state(fid, "accepted", annotator)
            for r in frames:
                t = self._grid_t(r.index)
                fid = self._frame_id(vid, r.index)
                old_review = copy.deepcopy(self.sidecar.review(fid))
                source = self._frame_id(vid, r.source)
                regions = [make_region(tag, pts) for tag in sorted(r.polygons) for pts in r.polygons[tag]]
                if add:
                    existing = self.project.regions(fid) if fid in self.project.data["assets"] else []
                    have = {g["tags"][0] for g in existing if g.get("tags")}
                    regions = [g for g in regions if g["tags"][0] not in have]
                    if not regions:
                        continue  # every ticked structure is already on this frame: left as it is
                    regions = [dict(g) for g in existing] + regions
                prov = {g["id"]: {"tool": "propagated", "propagation": {"run": run_id, "from": source}}
                        for g in regions}
                # annotator "": a machine write is not one of the person's saves in the per-annotator log
                _, old = self._write_frame(vid, t, regions, "", prov, None)
                self.sidecar.set_review(fid, {"run": run_id, "from": source, "state": "todo", "suspicious": r.reason,
                                              "model": run["model"], "device": run["device"]})
                snapshot.append((fid, t, old, old_review))
                written += 1
                suspicious += 1 if r.reason else 0
            done = True
        finally:
            if done or snapshot:  # also after a conflict half way: what was written is tracked and can be undone
                self.sidecar.add_run(run_id, {"video": vid, "mode": run["mode"], "tags": run["tags"], "frames": written,
                                              "suspicious": suspicious, "ms": run["ms"], "model": run["model"],
                                              "device": run["device"], "by": annotator, **run["plan"]})
                self.sidecar.save()
                self._undo[run_id] = (vid, snapshot)
        return {"summary": self.summary(), "written": written}

    def propagate_undo(self, run_id: str, annotator: str = "") -> dict:
        if run_id not in self._undo:
            raise RpcError("This propagation can no longer be undone.")
        vid, snapshot = self._undo.pop(run_id)
        left = list(snapshot)  # not undone yet; undone from the newest
        removed = 0
        try:
            while left:
                fid, t, old, old_review = left[-1]
                review = self.sidecar.review(fid)
                if old is None:  # the promoted frame: back to "to review", unless it was rejected or edited since
                    if review and review["state"] == "accepted":
                        self.sidecar.set_review(fid, old_review)
                elif review and review.get("run") == run_id and review["state"] == "todo":  # else: reviewed since, kept
                    self._write_frame(vid, t, old, "", {}, None)
                    self.sidecar.set_review(fid, old_review)
                    removed += 1
                left.pop()
        finally:  # also after a conflict half way: the sidecar matches the files, the rest can be undone again
            self.sidecar.save()
            if left:
                self._undo[run_id] = (vid, left)
        return {"summary": self.summary(), "removed": removed}

    def set_review_state(self, video_id: str, t: float, state: str, annotator: str = "",
                         regions: list[dict] | None = None, stats: dict | None = None) -> dict:
        p = self._require_project()
        if video_id not in p.data["assets"]:
            raise RpcError(f"unknown video {video_id}")
        fid = self._frame_id(video_id, self._fps_index(t))
        if self.sidecar.review(fid) is None:
            raise RpcError("This frame was not propagated.")
        if state == "rejected":
            regions = []
        if regions is not None:
            self._write_frame(video_id, t, regions, annotator, {}, stats)
        self.sidecar.set_review_state(fid, state, annotator, ms=(stats or {}).get("active_ms", 0))
        self.sidecar.save()
        return {"frame": self._frame_info(p.data["assets"][fid]), "video_state": p.data["assets"][video_id]["state"]}

    def propagate_progress(self) -> dict:
        return self.seed.propagation_progress()

    def propagate_cancel(self) -> dict:
        self.seed.cancel_propagation()
        return {"ok": True}

    def seed_retry(self) -> dict:
        return self.seed.retry()


METHODS = {"ping", "open_project", "create_project", "project_summary", "relink_video", "get_frame", "export",
           "reload_project", "import_master", "write_master_template", "recolor_master", "save_master_xlsx", "preview_master", "set_project_approach", "set_frame_regions", "add_tag",
           "seed_status", "seed_configure", "seed_prepare", "seed_sam", "seed_grow",
           "propagate_plan", "propagate_start", "propagate_progress", "propagate_cancel", "seed_retry",
           "propagate_apply", "propagate_undo", "set_review_state"}
# Errors whose message is meant for the user as is (no exception class name in front).
_USER_ERRORS = (RpcError, ProjectError, MasterError, ExportError, SeedError, ValueError)


def _error_reply(rid, method: str, e: Exception) -> dict:
    log.error("%s failed: %s\n%s", method, e, "".join(traceback.format_exception(e)))
    error = {"message": str(e) if isinstance(e, _USER_ERRORS) else f"{type(e).__name__}: {e}"}
    if isinstance(e, ProjectChangedError):
        error["code"] = "project_changed"
    return {"id": rid, "error": error}


def handle(session: Session, request: dict) -> dict | Future:
    """The reply, or a Future of it for slow work (SAM) running on the seed worker."""
    rid = request.get("id")
    method = request.get("method")
    try:
        if method not in METHODS:
            raise RpcError(f"unknown method {method!r}")
        result = getattr(session, method)(**(request.get("params") or {}))
    except Exception as e:  # report every failure to the UI, never crash the engine
        return _error_reply(rid, method, e)
    if not isinstance(result, Future):
        return {"id": rid, "result": result}
    reply: Future = Future()

    def done(f: Future) -> None:
        try:
            reply.set_result({"id": rid, "result": f.result()})
        except Exception as e:
            reply.set_result(_error_reply(rid, method, e))

    result.add_done_callback(done)
    return reply


def main() -> None:
    # The protocol keeps a private copy of the real stdout; fd 1 and sys.stdout then point at stderr, so a stray
    # print() (Python) or write(1, ...) (native code in a library) can never corrupt the JSON lines.
    proto = os.fdopen(os.dup(1), "w", encoding="utf-8")
    os.dup2(2, 1)
    sys.stdout = sys.stderr
    logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="[engine] %(levelname)s %(message)s")
    session = Session()
    lock = threading.Lock()  # replies come from the main thread and from the seed worker

    def send(response: dict) -> None:
        with lock:
            proto.write(json.dumps(response, ensure_ascii=False) + "\n")
            proto.flush()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except json.JSONDecodeError as e:
            send({"id": None, "error": {"message": f"invalid JSON: {e}"}})
            continue
        response = handle(session, request)
        if isinstance(response, Future):
            response.add_done_callback(lambda f: send(f.result()))
        else:
            send(response)
    session.seed.shutdown()


if __name__ == "__main__":
    main()
