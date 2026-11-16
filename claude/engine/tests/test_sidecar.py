from prolabeller.jsonio import read_json
from prolabeller.sidecar import SIDECAR_FORMAT, Sidecar
from prolabeller.vott.edit import make_region

SQ = [{"x": 0, "y": 0}, {"x": 10, "y": 0}, {"x": 10, "y": 10}]
SQ2 = [{"x": 1, "y": 0}, {"x": 10, "y": 0}, {"x": 10, "y": 10}]


def test_missing_sidecar_starts_empty_and_is_not_written_until_saved(tmp_path):
    s = Sidecar.load(tmp_path, "Case 1")
    assert s.path == tmp_path / "Case 1.prolabeller.json"
    assert s.approach is None and s.data["regions"] == {} and not s.path.exists()


def test_records_new_regions_with_provenance(tmp_path):
    s = Sidecar.load(tmp_path, "C")
    a, b = make_region("FD", SQ), make_region("TD", SQ)
    s.record_frame("f1", old=[], new=[a, b], annotator="MM",
                   provenance={a["id"]: {"tool": "polygon"}, b["id"]: {"tool": "copy", "copied_from": "r0"}},
                   stats={"active_ms": 4200, "vertices": 6})
    s.save()
    d = read_json(s.path)
    assert d["format"] == SIDECAR_FORMAT and d["annotators"] == ["MM"]
    ra, rb = d["regions"][a["id"]], d["regions"][b["id"]]
    assert ra["by"] == "MM" and ra["tool"] == "polygon" and ra["copied_from"] is None and ra["edited"] is False
    assert rb["tool"] == "copy" and rb["copied_from"] == "r0"
    assert d["frames"]["f1"]["MM"] == {"active_ms": 4200, "vertices": 6, "saves": 1}


def test_changed_region_is_marked_edited_and_deleted_kept(tmp_path):
    s = Sidecar.load(tmp_path, "C")
    a = make_region("FD", SQ)
    s.record_frame("f1", old=[], new=[a], annotator="MM", provenance={a["id"]: {"tool": "copy", "copied_from": "x"}})
    moved = {**a, "points": SQ2}
    s.record_frame("f1", old=[a], new=[moved], annotator="AB", provenance={})
    assert s.data["regions"][a["id"]]["edited"] is True
    assert s.data["regions"][a["id"]]["edited_by"] == ["AB"]
    s.record_frame("f1", old=[moved], new=[], annotator="AB", provenance={})
    assert s.data["regions"][a["id"]]["deleted"]
    assert s.data["annotators"] == ["MM", "AB"]


def test_stats_accumulate_per_annotator(tmp_path):
    s = Sidecar.load(tmp_path, "C")
    for _ in range(3):
        s.record_frame("f1", old=[], new=[], annotator="MM", provenance={}, stats={"active_ms": 1000, "vertices": 2})
    assert s.data["frames"]["f1"]["MM"] == {"active_ms": 3000, "vertices": 6, "saves": 3}


def test_roundtrip_and_settings(tmp_path):
    s = Sidecar.load(tmp_path, "C")
    s.approach = "pterional"
    s.master = {"name": "AENEAS labels", "version": "a1b2c3d4"}
    s.save()
    t = Sidecar.load(tmp_path, "C")
    assert t.approach == "pterional" and t.master == {"name": "AENEAS labels", "version": "a1b2c3d4"}


def test_unknown_regions_from_vott_are_attributed_to_vott(tmp_path):
    s = Sidecar.load(tmp_path, "C")
    legacy = make_region("FD", SQ)  # drawn in VoTT, no provenance
    moved = {**legacy, "points": SQ2}
    s.record_frame("f1", old=[legacy], new=[moved], annotator="MM", provenance={})
    r = s.data["regions"][legacy["id"]]
    assert r["tool"] == "vott" and r["by"] is None and r["edited"] is True


def test_undo_of_a_delete_restores_the_region_entry(tmp_path):
    s = Sidecar.load(tmp_path, "C")
    a = make_region("FD", SQ)
    s.record_frame("f1", old=[], new=[a], annotator="MM", provenance={a["id"]: {"tool": "lasso"}})
    s.record_frame("f1", old=[a], new=[], annotator="MM", provenance={})
    s.record_frame("f1", old=[], new=[a], annotator="MM", provenance={})  # undo
    entry = s.data["regions"][a["id"]]
    assert "deleted" not in entry and entry["tool"] == "lasso"


def test_seed_provenance_is_stored(tmp_path):
    sc = Sidecar.load(tmp_path, "P")
    new = [{"id": "n1", "tags": ["ICA"], "points": [{"x": 0, "y": 0}, {"x": 1, "y": 0}, {"x": 1, "y": 1}]}]
    seed = {"positive": 2, "negative": 1, "box": True, "wait_ms": 1400, "model": "large", "device": "mps"}
    sc.record_frame("f1", old=[], new=new, annotator="MM", provenance={"n1": {"tool": "sam", "seed": seed}})
    assert sc.data["regions"]["n1"]["tool"] == "sam"
    assert sc.data["regions"]["n1"]["seed"] == seed
    sc.record_frame("f1", old=[], new=[{**new[0], "id": "n2"}], annotator="MM", provenance={"n2": {"tool": "polygon"}})
    assert "seed" not in sc.data["regions"]["n2"]


from prolabeller.sidecar import Sidecar


def test_review_state_round_trip(tmp_path):
    sc = Sidecar.load(tmp_path, "P")
    assert sc.review("f1") is None and sc.data["export_unreviewed"] is True
    sc.set_review("f1", {"run": "r1", "from": "f0", "state": "todo", "suspicious": None})
    sc.set_review("f2", {"run": "r1", "from": "f0", "state": "todo", "suspicious": "ICA disappeared"})
    sc.set_review_state("f1", "accepted", "MM", ms=1200)
    sc.add_run("r1", {"frames": 2})
    sc.save()
    again = Sidecar.load(tmp_path, "P")
    assert again.review("f1")["state"] == "accepted" and again.review("f1")["reviewed_by"] == "MM"
    assert again.review("f1")["review_ms"] == 1200
    assert again.unreviewed() == {"f2"} and again.data["runs"]["r1"]["frames"] == 2
    again.set_review("f2", None)
    assert again.review("f2") is None


def test_propagated_regions_keep_their_origin(tmp_path):
    sc = Sidecar.load(tmp_path, "P")
    region = {"id": "x1", "type": "POLYGON", "tags": ["FD"], "points": [{"x": 0, "y": 0}] * 3}
    sc.record_frame("f1", old=[], new=[region], annotator="MM",
                    provenance={"x1": {"tool": "propagated", "propagation": {"run": "r1", "from": "f0"}}})
    entry = sc.data["regions"]["x1"]
    assert entry["tool"] == "propagated" and entry["propagation"] == {"run": "r1", "from": "f0"}


def test_back_to_todo_forgets_the_reviewer(tmp_path):
    sc = Sidecar.load(tmp_path, "P")
    sc.set_review("f1", {"run": "r1", "from": "f0", "state": "todo", "suspicious": None})
    sc.set_review_state("f1", "accepted", "MM")
    assert sc.review("f1")["reviewed_by"] == "MM" and sc.review("f1")["reviewed"]
    sc.set_review_state("f1", "todo", "MM")  # undo of the accept
    assert sc.review("f1")["state"] == "todo"
    assert "reviewed_by" not in sc.review("f1") and "reviewed" not in sc.review("f1")
