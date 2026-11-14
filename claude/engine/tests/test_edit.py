import os
import time
from pathlib import Path

import pytest

from conftest import build_vott_project
from prolabeller.jsonio import read_json, write_json
from prolabeller.vott.edit import make_region, new_region_id, set_frame_regions
from prolabeller.vott.ids import make_frame_asset
from prolabeller.vott.project import ProjectChangedError, create_project, load_project

SQUARE = [{"x": 10.5, "y": 20.0}, {"x": 110.0, "y": 20.0}, {"x": 110.0, "y": 70.25}, {"x": 10.5, "y": 70.25}]


def new_project(tmp_path):
    project, _ = create_project("Case", tmp_path / "src", tmp_path / "prj", [(Path("/v/clip.mp4"), 1920, 1080)])
    return project, project.videos()[0]["id"]


def test_region_id_looks_like_vott_shortid():
    ids = {new_region_id() for _ in range(200)}
    assert len(ids) == 200
    assert all(len(i) == 10 and set(i) <= set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") for i in ids)


def test_make_region_layout_and_bounding_box():
    r = make_region("FD", SQUARE)
    assert list(r) == ["id", "type", "tags", "boundingBox", "points"]
    assert r["type"] == "POLYGON" and r["tags"] == ["FD"]
    assert r["boundingBox"] == {"height": 50.25, "width": 99.5, "left": 10.5, "top": 20.0}
    assert r["points"] == SQUARE and r["points"] is not SQUARE


@pytest.mark.parametrize("points", [[], SQUARE[:2]])
def test_degenerate_polygons_are_refused(points):
    with pytest.raises(ValueError):
        make_region("FD", points)


def test_untagged_region_is_refused(tmp_path):
    project, vid = new_project(tmp_path)
    bad = make_region("FD", SQUARE)
    bad["tags"] = []
    with pytest.raises(ValueError):
        set_frame_regions(project, vid, 1.0, [bad])


def test_labelling_a_new_frame_writes_what_vott_writes(tmp_path):
    project, vid = new_project(tmp_path)
    region = make_region("dura", SQUARE)
    frame_id = set_frame_regions(project, vid, 1.67, [region])  # snapped to the 15 fps grid

    data = read_json(project.vott_path)
    frame = data["assets"][frame_id]
    assert frame["name"] == "clip.mp4#t=1.666667" and frame["state"] == 2
    assert list(data["assets"])[-1] == frame_id  # appended
    assert data["assets"][vid]["state"] == 2  # video becomes tagged
    assert data["lastVisitedAssetId"] == frame_id

    meta = read_json(project.folder / f"{frame_id}-asset.json")
    assert list(meta) == ["asset", "regions", "version"] and meta["version"] == "2.2.0"
    assert meta["asset"] == frame and meta["regions"] == [region]

    video_meta = read_json(project.folder / f"{vid}-asset.json")
    assert video_meta == {"asset": data["assets"][vid], "regions": [], "version": "2.2.0"}

    reopened = load_project(project.folder)
    assert reopened.regions(frame_id) == [region]


def test_removing_all_regions_sets_visited_and_keeps_file(tmp_path):
    project, vid = new_project(tmp_path)
    frame_id = set_frame_regions(project, vid, 2, [make_region("FD", SQUARE)])
    set_frame_regions(project, vid, 2, [])
    data = read_json(project.vott_path)
    assert data["assets"][frame_id]["state"] == 1
    assert read_json(project.folder / f"{frame_id}-asset.json")["regions"] == []
    assert data["assets"][vid]["state"] == 2  # VoTT never downgrades the root video


def test_editing_an_existing_vott_frame_keeps_its_asset_untouched(tmp_path):
    folder = build_vott_project(tmp_path / "t", Path("/videos/clip A.mp4"))
    project = load_project(folder)
    vid = project.videos()[0]["id"]
    [visited] = [f for f in project.frames(vid) if f["state"] == 1]  # in .vott, no metadata file
    before = dict(visited)
    frame_id = set_frame_regions(project, vid, visited["timestamp"], [make_region("ICA", SQUARE)])
    assert frame_id == visited["id"]
    meta = read_json(folder / f"{frame_id}-asset.json")
    assert meta["asset"] == {**before, "state": 2}
    assert list(read_json(folder / "Synthetic Case.vott")["assets"]).count(frame_id) == 1


def test_only_touched_files_are_rewritten(tmp_path):
    folder = build_vott_project(tmp_path / "t", Path("/videos/clip A.mp4"))
    project = load_project(folder)
    vid = project.videos()[0]["id"]
    others = {p: p.read_bytes() for p in folder.glob("*-asset.json")}
    stamps = {p: p.stat().st_mtime_ns for p in others}
    set_frame_regions(project, vid, 3.0, [make_region("FD", SQUARE)])
    for p, content in others.items():
        assert p.read_bytes() == content and p.stat().st_mtime_ns == stamps[p]


def test_refuses_to_overwrite_changes_made_by_another_program(tmp_path):
    project, vid = new_project(tmp_path)
    set_frame_regions(project, vid, 1, [make_region("FD", SQUARE)])
    # VoTT saves the project behind our back
    data = read_json(project.vott_path)
    data["tags"].append({"name": "added in VoTT", "color": "#000000"})
    time.sleep(0.01)
    write_json(project.vott_path, data)
    os.utime(project.vott_path)
    with pytest.raises(ProjectChangedError):
        set_frame_regions(project, vid, 2, [make_region("FD", SQUARE)])
    assert "added in VoTT" in [t["name"] for t in read_json(project.vott_path)["tags"]]  # not lost

    project.reload()
    set_frame_regions(project, vid, 2, [make_region("FD", SQUARE)])
    assert "added in VoTT" in [t["name"] for t in read_json(project.vott_path)["tags"]]


def test_frame_asset_matches_vott_identity(tmp_path):
    project, vid = new_project(tmp_path)
    frame_id = set_frame_regions(project, vid, 80.47, [make_region("FD", SQUARE)])
    assert frame_id == make_frame_asset(project.data["assets"][vid], 80.466667)["id"]
