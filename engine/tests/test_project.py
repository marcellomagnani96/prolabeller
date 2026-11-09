from pathlib import Path

import pytest

from conftest import golden_projects
from prolabeller.jsonio import read_json
from prolabeller.vott.crypto import decrypt_object
from prolabeller.vott.project import ProjectError, create_project, load_project


def _snapshot(folder: Path) -> dict[str, bytes]:
    return {p.name: p.read_bytes() for p in folder.iterdir() if p.is_file()}


def test_load_exposes_videos_frames_and_regions(vott_project):
    p = load_project(vott_project)
    assert p.name == "Synthetic Case" and p.fps == 15
    assert [t["name"] for t in p.tags] == ["FD", "ICA"]
    [video] = p.videos()
    assert video["name"] == "clip A.mp4"
    frames = p.frames(video["id"])
    assert [f["timestamp"] for f in frames] == [0.466667, 1, 2]
    assert [f["state"] for f in frames] == [2, 1, 2]
    assert [r["id"] for r in p.regions(frames[2]["id"])] == ["r1", "r2"]
    assert p.regions(frames[1]["id"]) == []


def test_save_unchanged_project_is_byte_identical(vott_project):
    before = _snapshot(vott_project)
    load_project(vott_project).save()
    assert _snapshot(vott_project) == before


def test_load_requires_exactly_one_vott_file(tmp_path, vott_project):
    with pytest.raises(ProjectError):
        load_project(tmp_path)  # no .vott here
    (vott_project / "other.vott").write_text("{}")
    with pytest.raises(ProjectError):
        load_project(vott_project)


def test_backups_with_other_suffixes_are_ignored(vott_project):
    (vott_project / "Synthetic Case.vott.prima-del-merge").write_text("garbage")
    assert load_project(vott_project).name == "Synthetic Case"


def test_create_project_multi_clip(tmp_path):
    src = tmp_path / "Video input"
    tgt = tmp_path / "Case 1"
    videos = [(src / "b.mp4", 1920, 1080), (src / "a.mp4", 1280, 720)]
    project, token = create_project("Case 1", src, tgt, videos, fps=15, tags=[("FD", "#5db300")])
    data = read_json(tgt / "Case 1.vott")
    assert list(data) == ["name", "securityToken", "sourceConnection", "targetConnection", "videoSettings",
                          "tags", "id", "activeLearningSettings", "exportFormat", "version",
                          "lastVisitedAssetId", "assets"]
    assert data["securityToken"] == token["name"] == "Case 1 Token"
    assert decrypt_object(data["sourceConnection"]["providerOptions"]["encrypted"], token["key"]) == {
        "folderPath": str(src)}
    assert decrypt_object(data["targetConnection"]["providerOptions"]["encrypted"], token["key"]) == {
        "folderPath": str(tgt)}
    assert decrypt_object(data["exportFormat"]["providerOptions"]["encrypted"], token["key"]) == {
        "assetState": "tagged", "includeImages": True}
    assert [v["name"] for v in project.videos()] == ["a.mp4", "b.mp4"]  # sorted like a folder listing
    assert data["tags"] == [{"name": "FD", "color": "#5db300"}]
    assert data["lastVisitedAssetId"] == project.videos()[0]["id"]
    assert load_project(tgt).videos() == project.videos()


def test_create_project_refuses_to_overwrite(tmp_path):
    create_project("X", tmp_path / "s", tmp_path / "t", [])
    with pytest.raises(ProjectError):
        create_project("X", tmp_path / "s", tmp_path / "t", [])


@pytest.mark.skipif(not golden_projects(), reason="PROLABELLER_GOLDEN_DIR not set")
@pytest.mark.parametrize("folder", golden_projects(), ids=lambda p: p.name)
def test_golden_roundtrip_is_byte_identical(folder, copy_tree):
    work = copy_tree(folder)
    before = _snapshot(work)
    p = load_project(work)
    assert p.videos(), "no video assets found"
    p.save()
    assert _snapshot(work) == before
