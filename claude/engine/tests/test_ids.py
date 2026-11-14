import hashlib
from pathlib import Path

from prolabeller.jsonio import read_json, write_json
from prolabeller.vott.ids import (
    asset_id,
    encode_file_uri,
    js_number,
    make_frame_asset,
    make_video_asset,
    snap_timestamp,
)


def test_encode_file_uri_matches_js_encodeURI():
    assert (
        encode_file_uri("/Users/a/AI - x & y/AI-01 · Z/v.mp4")
        == "file:/Users/a/AI%20-%20x%20&%20y/AI-01%20%C2%B7%20Z/v.mp4"
    )


def test_encode_file_uri_windows_path_and_reserved_chars():
    assert encode_file_uri("C:\\v\\a#b?.mp4") == "file:C:/v/a%23b%3F.mp4"


def test_asset_id_is_md5_of_uri():
    uri = "file:/d/v.mp4"
    assert asset_id(uri) == hashlib.md5(uri.encode()).hexdigest()


def test_js_number_formats_like_javascript():
    values = (8.0, 8, 42.4, 80.466667, 0.066667, 0.0)
    assert [js_number(x) for x in values] == ["8", "8", "42.4", "80.466667", "0.066667", "0"]


def test_snap_timestamp_rounds_to_frame_grid_and_6_decimals():
    assert snap_timestamp(80.47) == 80.466667
    assert snap_timestamp(8.0) == 8
    assert snap_timestamp(1 / 15) == 0.066667
    assert snap_timestamp(1 / 30) == 0.066667  # half a frame rounds up, like Math.round
    assert snap_timestamp(0.2, fps=10) == 0.2


def test_video_asset_layout():
    v = make_video_asset(Path("/d/my clip.mp4"), 1920, 1080)
    assert list(v) == ["format", "id", "name", "path", "size", "state", "type"]
    assert v["path"] == "file:/d/my%20clip.mp4"
    assert v["id"] == asset_id(v["path"])
    assert v == {**v, "format": "mp4", "name": "my clip.mp4", "state": 1, "type": 2,
                 "size": {"width": 1920, "height": 1080}}


def test_frame_asset_reproduces_vott_quirks():
    v = make_video_asset(Path("/d/v.mp4"), 1920, 1080)
    f = make_frame_asset(v, 80.466667)
    assert list(f) == ["id", "format", "state", "type", "name", "path", "size", "parent", "timestamp"]
    assert f["name"] == "v.mp4#t=80.466667"
    assert f["path"] == "file:/d/v.mp4#t=80.466667"
    assert f["id"] == hashlib.md5(b"file:/d/v.mp4#t=80.466667").hexdigest()
    assert f["format"] == "466667"  # VoTT takes the text after the last "."
    assert f["type"] == 3 and f["timestamp"] == 80.466667
    assert f["parent"] == v and f["parent"] is not v
    assert make_frame_asset(v, 8)["format"] == "mp4"
    assert make_frame_asset(v, 8)["name"] == "v.mp4#t=8"
    assert make_frame_asset(v, 42.4)["format"] == "4"


def test_write_json_matches_json_stringify_4(tmp_path):
    p = tmp_path / "x.json"
    write_json(p, {"name": "AI-01 · Z", "n": [1, 2.5], "o": {}})
    text = p.read_bytes().decode("utf-8")
    assert text == '{\n    "name": "AI-01 · Z",\n    "n": [\n        1,\n        2.5\n    ],\n    "o": {}\n}'
    assert read_json(p) == {"name": "AI-01 · Z", "n": [1, 2.5], "o": {}}
