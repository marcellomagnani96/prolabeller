import base64
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from conftest import build_vott_project

ENGINE_SRC = Path(__file__).resolve().parents[1] / "src"


class Engine:
    """Drive the engine exactly like the Electron app does: JSON lines over stdin/stdout."""

    def __init__(self, env: dict | None = None):
        env = {**os.environ, "PYTHONPATH": str(ENGINE_SRC), **(env or {})}
        self.proc = subprocess.Popen(
            [sys.executable, "-m", "prolabeller.rpc"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, text=True, env=env,
        )
        self.next_id = 0

    def call(self, method: str, **params):
        self.next_id += 1
        self.proc.stdin.write(json.dumps({"id": self.next_id, "method": method, "params": params}) + "\n")
        self.proc.stdin.flush()
        reply = json.loads(self.proc.stdout.readline())
        assert reply["id"] == self.next_id
        return reply

    def close(self):
        self.proc.stdin.close()
        assert self.proc.wait(timeout=10) == 0


@pytest.fixture
def engine():
    e = Engine()
    yield e
    e.close()


def test_ping(engine):
    assert engine.call("ping")["result"]["engine"] == "prolabeller"


def test_unknown_method_and_bad_params_are_errors_not_crashes(engine):
    assert "unknown method" in engine.call("nope")["error"]["message"]
    assert "error" in engine.call("open_project", folder="/does/not/exist")
    assert "error" in engine.call("get_frame", video_id="x", t=0)  # no project open
    assert engine.call("ping")["result"]  # still alive


def test_open_navigate_export(engine, tmp_path, gray_video):
    folder = build_vott_project(tmp_path / "t", gray_video)
    summary = engine.call("open_project", folder=str(folder))["result"]
    assert summary["name"] == "Synthetic Case" and summary["fps"] == 15
    assert summary["security_token"] == "Synthetic Case Token"
    [video] = summary["videos"]
    assert video["exists"] and video["duration"] == pytest.approx(4.0, abs=0.05)
    assert video["width"] == 320
    frames = summary["frames"][video["id"]]
    assert [f["timestamp"] for f in frames] == [0.466667, 1, 2]
    assert [r["tags"] for r in frames[2]["regions"]] == [["FD"], ["ICA"]]

    frame = engine.call("get_frame", video_id=video["id"], t=0.47)["result"]
    assert frame["t"] == 0.466667 and (frame["width"], frame["height"]) == (320, 240)
    assert base64.b64decode(frame["jpeg_b64"])[:2] == b"\xff\xd8"

    exported = engine.call("export")["result"]
    assert exported["count"] == 2 and Path(exported["path"]).is_file() and exported["previous"] is None
    again = engine.call("export")["result"]
    assert Path(again["previous"]).is_dir()  # the first export was kept, not overwritten


def test_missing_video_can_be_relinked(engine, tmp_path, gray_video):
    folder = build_vott_project(tmp_path / "t", Path("/moved/away/gray ramp.mp4"))
    summary = engine.call("open_project", folder=str(folder))["result"]
    vid = summary["videos"][0]["id"]
    assert summary["videos"][0]["exists"] is False
    assert "error" in engine.call("get_frame", video_id=vid, t=0)
    summary = engine.call("relink_video", video_id=vid, path=str(gray_video))["result"]
    assert summary["videos"][0]["exists"] and summary["videos"][0]["path"] == str(gray_video)
    assert engine.call("get_frame", video_id=vid, t=1)["result"]["t"] == 1


def test_create_project_from_video_folder(engine, tmp_path, gray_video):
    src = gray_video.parent
    tgt = tmp_path / "out"
    result = engine.call("create_project", name="New Case", source_dir=str(src), target_dir=str(tgt))["result"]
    assert result["token"]["name"] == "New Case Token" and result["token"]["key"]
    assert [v["name"] for v in result["summary"]["videos"]] == ["gray ramp.mp4"]
    assert (tgt / "New Case.vott").is_file()
    assert "error" in engine.call("create_project", name="Empty", source_dir=str(tmp_path / "none"),
                                  target_dir=str(tgt / "x"))


SQUARE = [{"x": 10, "y": 10}, {"x": 60, "y": 10}, {"x": 60, "y": 40}]


def _region(tag, rid="r_test_0001"):
    from prolabeller.vott.edit import make_region
    return make_region(tag, SQUARE, region_id=rid)


def test_set_frame_regions_saves_and_records_provenance(engine, tmp_path, gray_video):
    folder = build_vott_project(tmp_path / "t", gray_video)
    vid = engine.call("open_project", folder=str(folder))["result"]["videos"][0]["id"]
    r = engine.call("set_frame_regions", video_id=vid, t=3.0, regions=[_region("FD")], annotator="MM",
                    provenance={"r_test_0001": {"tool": "polygon"}}, stats={"active_ms": 1500, "vertices": 3})
    frame = r["result"]["frame"]
    assert frame["timestamp"] == 3 and frame["state"] == 2 and frame["regions"][0]["tags"] == ["FD"]
    summary = engine.call("project_summary")["result"]
    assert 3 in [f["timestamp"] for f in summary["frames"][vid]]
    side = json.loads((folder / "Synthetic Case.prolabeller.json").read_text())
    assert side["regions"]["r_test_0001"]["by"] == "MM"
    assert side["frames"][frame["id"]]["MM"]["active_ms"] == 1500


def test_external_change_is_reported_with_code_and_reload_fixes_it(engine, tmp_path, gray_video):
    folder = build_vott_project(tmp_path / "t", gray_video)
    vid = engine.call("open_project", folder=str(folder))["result"]["videos"][0]["id"]
    vott = folder / "Synthetic Case.vott"
    data = json.loads(vott.read_text())
    data["tags"].append({"name": "from VoTT", "color": "#000000"})
    vott.write_text(json.dumps(data, indent=4))
    reply = engine.call("set_frame_regions", video_id=vid, t=1, regions=[_region("FD")], annotator="MM")
    assert reply["error"]["code"] == "project_changed"
    summary = engine.call("reload_project")["result"]
    assert "from VoTT" in [t["name"] for t in summary["tags"]]
    assert "result" in engine.call("set_frame_regions", video_id=vid, t=1, regions=[_region("FD")], annotator="MM")


def test_master_import_and_project_approach(engine, tmp_path, gray_video):
    from test_labels import ROWS, write_template
    master = engine.call("import_master", path=str(write_template(tmp_path / "m.xlsx", ROWS)))["result"]
    assert list(master["approaches"]) == ["pterional", "endoscopic"]
    folder = build_vott_project(tmp_path / "t", gray_video)
    assert engine.call("open_project", folder=str(folder))["result"]["approach"] is None
    preview = engine.call("preview_master", approach="pterional", master=master)["result"]
    assert preview == {"added": ["Su"], "recolored": ["ICA"], "extra": []}
    assert engine.call("open_project", folder=str(folder))["result"]["tags"] == [
        {"name": "FD", "color": "#5db300"}, {"name": "ICA", "color": "#e81123"}]  # preview saves nothing
    r = engine.call("set_project_approach", approach="pterional", master=master)["result"]
    assert r["report"]["added"] == ["Su"] and r["report"]["recolored"] == ["ICA"]  # FD already has its colour
    assert r["summary"]["approach"] == "pterional" and r["summary"]["master"]["version"] == master["version"]
    assert [t["name"] for t in r["summary"]["tags"]] == ["FD", "ICA", "Su"]
    reopened = engine.call("open_project", folder=str(folder))["result"]
    assert reopened["approach"] == "pterional"


def test_bad_master_is_a_readable_error(engine, tmp_path):
    from test_labels import write_template
    reply = engine.call("import_master", path=str(write_template(tmp_path / "m.xlsx", [("p", "FD", "A", "", None, None)])))
    assert "category" in reply["error"]["message"]


def test_create_project_with_approach(engine, tmp_path, gray_video):
    from test_labels import ROWS, write_template
    master = engine.call("import_master", path=str(write_template(tmp_path / "m.xlsx", ROWS)))["result"]
    r = engine.call("create_project", name="P", source_dir=str(gray_video.parent), target_dir=str(tmp_path / "o"),
                    approach="endoscopic", master=master)["result"]
    assert [t["name"] for t in r["summary"]["tags"]] == ["ICA"] and r["summary"]["approach"] == "endoscopic"


def test_add_tag(engine, tmp_path, gray_video):
    folder = build_vott_project(tmp_path / "t", gray_video)
    engine.call("open_project", folder=str(folder))
    tags = engine.call("add_tag", name="SSV", color="#123456")["result"]["tags"]
    assert tags[-1] == {"name": "SSV", "color": "#123456"}
    assert "already exists" in engine.call("add_tag", name="SSV", color="#000000")["error"]["message"]
    assert "error" in engine.call("add_tag", name="  ", color="#000000")
    data = json.loads((folder / "Synthetic Case.vott").read_text())
    assert data["tags"][-1]["name"] == "SSV"


def test_seed_over_stdio_without_weights(tmp_path, gray_video):
    e = Engine(env={"PROLABELLER_MODELS_DIR": str(tmp_path / "no-models")})
    try:
        status = e.call("seed_status")["result"]
        assert status["available"] is False and status["state"] == "idle"
        folder = build_vott_project(tmp_path / "t", gray_video)
        vid = e.call("open_project", folder=str(folder))["result"]["videos"][0]["id"]
        grown = e.call("seed_grow", video_id=vid, t=1.0, seed=[10, 10], tolerance=10, detail=30)["result"]
        assert len(grown["polygons"]) == 1
        err = e.call("seed_prepare", video_id=vid, t=1.0)["error"]
        assert "SAM model not found" in err["message"]
    finally:
        e.close()


def test_stray_prints_never_reach_the_protocol_stream():
    # A library that print()s (or a C extension that write()s to fd 1) must not corrupt the JSON lines the app
    # reads. Run the real main() in a child process whose ping() is made noisy, and look at what arrives on stdout.
    script = (
        "import os, prolabeller.rpc as rpc\n"
        "ping = rpc.Session.ping\n"
        "def noisy(self):\n"
        "    print('python-level noise')\n"
        "    os.write(1, b'native-level noise\\n')\n"
        "    return ping(self)\n"
        "rpc.Session.ping = noisy\n"
        "rpc.main()\n"
    )
    env = {**os.environ, "PYTHONPATH": str(ENGINE_SRC)}
    done = subprocess.run([sys.executable, "-c", script], input=json.dumps({"id": 1, "method": "ping"}) + "\n",
                          capture_output=True, text=True, env=env, timeout=30)
    assert done.returncode == 0
    lines = done.stdout.splitlines()
    assert len(lines) == 1 and json.loads(lines[0])["result"]["engine"] == "prolabeller"  # only the reply
    assert "python-level noise" in done.stderr and "native-level noise" in done.stderr  # it went to the log
