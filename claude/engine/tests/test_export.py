import os
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from conftest import build_vott_project, golden_projects
from prolabeller.jsonio import dumps, read_json
from prolabeller.video.frames import FrameReader
from prolabeller.vott.export import ExportError, backup_previous_export, export_vott_json
from prolabeller.vott.ids import file_uri_to_path
from prolabeller.vott.project import load_project


def test_file_uri_to_path_inverts_encoding():
    assert file_uri_to_path("file:/a/AI%20-%20x%20&%20y/AI-01%20%C2%B7%20Z/v%23.mp4") == Path(
        "/a/AI - x & y/AI-01 · Z/v#.mp4")


def test_export_json_layout(vott_project):
    project = load_project(vott_project)
    out = export_vott_json(project, include_images=False).json_path
    assert out == vott_project / "vott-json-export" / "Synthetic-Case-export.json"
    data = read_json(out)
    assert list(data) == ["name", "securityToken", "videoSettings", "tags", "id",
                          "activeLearningSettings", "version", "lastVisitedAssetId", "assets"]
    # Only tagged frames, video excluded, in REVERSE .vott order (2.0 is before 0.466667 there).
    names = [a["asset"]["name"] for a in data["assets"].values()]
    assert names == ["clip A.mp4#t=0.466667.jpg", "clip A.mp4#t=2.jpg"]
    last = list(data["assets"].values())[-1]
    meta = project.metadata[last["asset"]["id"]]
    assert last["regions"] == meta["regions"] and last["version"] == "2.2.0"
    assert meta["asset"]["name"] == "clip A.mp4#t=2"  # project data untouched
    assert out.read_text(encoding="utf-8") == dumps(data)


def test_tagged_asset_without_metadata_file_exports_empty_regions(vott_project):
    project = load_project(vott_project)
    frame_id = next(a["id"] for a in project.data["assets"].values() if a.get("timestamp") == 1)
    project.data["assets"][frame_id]["state"] = 2
    data = read_json(export_vott_json(project, include_images=False).json_path)
    assert data["assets"][frame_id]["regions"] == []


def test_export_images_are_the_right_frames(tmp_path, gray_video):
    folder = build_vott_project(tmp_path / "t", gray_video)
    project = load_project(folder)
    export_vott_json(project)
    reader = FrameReader(gray_video)
    for t, name in [(2, "gray ramp.mp4#t=2.jpg"), (0.466667, "gray ramp.mp4#t=0.466667.jpg")]:
        img = np.asarray(Image.open(folder / "vott-json-export" / name))
        assert img.shape == (240, 320, 3)
        assert np.abs(img.astype(int) - reader.frame_at(t).astype(int)).mean() < 2


def test_missing_video_is_reported(vott_project):
    with pytest.raises(ExportError, match="clip A.mp4"):
        export_vott_json(load_project(vott_project))


def test_video_location_override(tmp_path, gray_video):
    folder = build_vott_project(tmp_path / "t", Path("/elsewhere/gray ramp.mp4"))
    project = load_project(folder)
    video_id = project.videos()[0]["id"]
    export_vott_json(project, video_paths={video_id: gray_video})
    assert (folder / "vott-json-export" / "gray ramp.mp4#t=2.jpg").exists()


def _psnr(a: np.ndarray, b: np.ndarray) -> float:
    mse = np.mean((a.astype(float) - b.astype(float)) ** 2)
    return 99.0 if mse == 0 else float(10 * np.log10(255**2 / mse))


def _locate_videos(project) -> dict[str, Path]:
    """Videos may have moved since labelling: look them up by name under PROLABELLER_GOLDEN_VIDEO_DIR."""
    root = os.environ.get("PROLABELLER_GOLDEN_VIDEO_DIR")
    found = {}
    for v in project.videos():
        if not file_uri_to_path(v["path"]).is_file() and root:
            hits = sorted(Path(root).rglob(v["name"]))
            if hits:
                found[v["id"]] = hits[0]
    return found


@pytest.mark.skipif(not golden_projects(), reason="PROLABELLER_GOLDEN_DIR not set")
@pytest.mark.parametrize("folder", golden_projects(), ids=lambda p: p.name)
def test_golden_export_matches_vott(folder, copy_tree):
    """Our export of a real project vs VoTT's export of it.

    If the project was not edited after VoTT's export, the JSON must be byte-identical.
    Otherwise every frame we export must appear, identical, in VoTT's export, in the same order.
    Images must be the same frames (PSNR > 40 dB; bytes differ because JPEG encoders differ).
    """
    reference_dir = folder / "vott-json-export"
    [reference_json] = reference_dir.glob("*-export.json")
    reference = read_json(reference_json)
    work = copy_tree(folder)
    project = load_project(work)
    out = export_vott_json(project, video_paths=_locate_videos(project)).json_path
    ours = read_json(out)
    assert out.name == reference_json.name
    assert {k: v for k, v in ours.items() if k != "assets"} == {k: v for k, v in reference.items() if k != "assets"}
    if ours["assets"].keys() == reference["assets"].keys():
        assert out.read_bytes() == reference_json.read_bytes()
    else:
        print(f"{folder.name}: project edited after VoTT export "
              f"({len(ours['assets'])} tagged now, {len(reference['assets'])} in VoTT export)")
        assert all(reference["assets"].get(k) == v for k, v in ours["assets"].items())
        ref_order = [k for k in reference["assets"] if k in ours["assets"]]
        assert ref_order == list(ours["assets"])
    for name in (a["asset"]["name"] for a in ours["assets"].values()):
        mine = np.asarray(Image.open(out.parent / name).convert("RGB"))
        theirs = np.asarray(Image.open(reference_dir / name).convert("RGB"))
        assert mine.shape == theirs.shape
        assert _psnr(mine, theirs) > 40, name


def test_existing_export_is_kept_not_overwritten(tmp_path, gray_video):
    folder = build_vott_project(tmp_path / "t", gray_video)
    old = folder / "vott-json-export"
    old.mkdir()
    (old / "Synthetic-Case-export.json").write_text("original VoTT export")
    (old / "gray ramp.mp4#t=2.jpg").write_bytes(b"original jpeg")
    result = export_vott_json(load_project(folder))
    [backup] = folder.glob("vott-json-export.previous-*")
    assert result.previous == backup and result.count == 2
    assert (backup / "Synthetic-Case-export.json").read_text() == "original VoTT export"
    assert (backup / "gray ramp.mp4#t=2.jpg").read_bytes() == b"original jpeg"
    assert read_json(old / "Synthetic-Case-export.json")["name"] == "Synthetic Case"


def test_two_exports_in_a_row_keep_both_previous_versions(tmp_path, gray_video):
    folder = build_vott_project(tmp_path / "t", gray_video)
    project = load_project(folder)
    export_vott_json(project, include_images=False)
    first = backup_previous_export(folder)
    second_target = export_vott_json(project, include_images=False).json_path
    assert first is not None and first.is_dir() and second_target.is_file()
    assert backup_previous_export(folder) != first  # unique names, nothing ever replaced
    assert len(list(folder.glob("vott-json-export.previous-*"))) == 2


def test_failed_export_does_not_move_the_previous_one(vott_project):
    old = vott_project / "vott-json-export"
    old.mkdir()
    (old / "keep.json").write_text("x")
    with pytest.raises(ExportError):
        export_vott_json(load_project(vott_project))  # video missing
    assert (old / "keep.json").read_text() == "x"
    assert not list(vott_project.glob("vott-json-export.previous-*"))


def test_excluded_frames_are_not_exported(vott_project):
    from prolabeller.vott.export import tagged_metadata
    from prolabeller.vott.project import load_project

    p = load_project(vott_project)
    all_ids = [m["asset"]["id"] for m in tagged_metadata(p)]
    assert len(all_ids) == 2
    kept = [m["asset"]["id"] for m in tagged_metadata(p, exclude={all_ids[0]})]
    assert kept == all_ids[1:]
