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

    def __init__(self):
        env = {**os.environ, "PYTHONPATH": str(ENGINE_SRC)}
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
