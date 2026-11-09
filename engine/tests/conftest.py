"""Shared fixtures. Synthetic data only: real (patient) data comes from PROLABELLER_GOLDEN_DIR."""

import os
import shutil
import subprocess
from pathlib import Path

import pytest

from prolabeller.jsonio import write_json
from prolabeller.vott.ids import STATE_TAGGED, make_frame_asset, make_video_asset


def polygon(tag: str, x: float, y: float, w: float, h: float, rid: str) -> dict:
    return {
        "id": rid,
        "type": "POLYGON",
        "tags": [tag],
        "boundingBox": {"height": h, "width": w, "left": x, "top": y},
        "points": [{"x": x, "y": y}, {"x": x + w, "y": y}, {"x": x + w, "y": y + h}],
    }


def build_vott_project(folder: Path, video_path: Path, size=(320, 240)) -> Path:
    """Write a small VoTT-style project: 1 video, 3 visited frames, 2 of them tagged."""
    folder.mkdir(parents=True, exist_ok=True)
    video = make_video_asset(video_path, *size)
    video["state"] = STATE_TAGGED
    frames = [make_frame_asset(video, t) for t in (2.0, 0.466667, 1.0)]
    frames[0]["state"] = STATE_TAGGED
    frames[1]["state"] = STATE_TAGGED
    frames[0]["parent"]["state"] = 1
    project = {
        "name": "Synthetic Case",
        "securityToken": "Synthetic Case Token",
        "sourceConnection": {"name": "src", "providerType": "localFileSystemProxy",
                             "providerOptions": {"encrypted": "x"}, "id": "srcid"},
        "targetConnection": {"name": "tgt", "providerType": "localFileSystemProxy",
                             "providerOptions": {"encrypted": "y"}, "id": "tgtid"},
        "videoSettings": {"frameExtractionRate": 15},
        "tags": [{"name": "FD", "color": "#5db300"}, {"name": "ICA", "color": "#e81123"}],
        "id": "projid",
        "activeLearningSettings": {"autoDetect": False, "predictTag": True, "modelPathType": "coco"},
        "exportFormat": {"providerType": "vottJson", "providerOptions": {"encrypted": "z"}},
        "version": "2.2.0",
        "lastVisitedAssetId": frames[0]["id"],
        "assets": {video["id"]: video, **{f["id"]: f for f in frames}},
    }
    write_json(folder / "Synthetic Case.vott", project)
    regions = {
        frames[0]["id"]: [polygon("FD", 10, 20, 100, 50, "r1"), polygon("ICA", 150, 60, 40.5, 30.25, "r2")],
        frames[1]["id"]: [polygon("ICA", 5, 5, 20, 20, "r3")],
    }
    for f in frames[:2]:
        write_json(folder / f"{f['id']}-asset.json", {"asset": f, "regions": regions[f["id"]], "version": "2.2.0"})
    return folder


@pytest.fixture
def vott_project(tmp_path) -> Path:
    return build_vott_project(tmp_path / "target", Path("/videos/clip A.mp4"))


@pytest.fixture(scope="session")
def gray_video(tmp_path_factory) -> Path:
    """30 fps, 4 s, 320x240 video where frame i is solid gray 2*i (decodable to verify seeking)."""
    out = tmp_path_factory.mktemp("video") / "gray ramp.mp4"
    expr = "geq=lum='2*N':cb=128:cr=128"
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:s=320x240:r=30:d=4",
         "-vf", expr, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "15", "-crf", "0", str(out)],
        check=True,
    )
    return out


def golden_dir() -> Path | None:
    d = os.environ.get("PROLABELLER_GOLDEN_DIR")
    return Path(d) if d else None


def golden_projects() -> list[Path]:
    d = golden_dir()
    if not d:
        return []
    return sorted(p.parent for p in d.glob("*/*.vott"))


@pytest.fixture
def copy_tree(tmp_path):
    def _copy(src: Path) -> Path:
        dst = tmp_path / src.name
        shutil.copytree(src, dst, ignore=shutil.ignore_patterns("vott-json-export", "_backup"))
        return dst
    return _copy
