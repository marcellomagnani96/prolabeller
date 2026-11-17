from pathlib import Path

import openpyxl
import pytest
from openpyxl.styles import PatternFill

from prolabeller.labels import (
    MasterError,
    apply_master,
    convert_legacy_sheet,
    read_master_xlsx,
    write_master_xlsx,
)
from prolabeller.vott.project import create_project


def write_template(path: Path, rows: list[tuple], header=("approach", "acronym", "full name", "category", "color", "key")):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "labels"
    ws.append(["AENEAS label master"])  # free text above the header is allowed
    ws.append(list(header))
    for r in rows:
        ws.append(list(r))
    wb.save(path)
    return path


ROWS = [
    ("pterional", "FD", "Frontal dura", "Dura", "#5db300", 1),
    ("pterional", "ICA", "Internal carotid artery", "Vessels", None, 2),
    ("pterional", "Su", "Suction", "Instruments", "", None),
    ("endoscopic", "ICA", "Internal carotid artery", "Vessels", "#e81123", None),
]


def test_read_template(tmp_path):
    m = read_master_xlsx(write_template(tmp_path / "m.xlsx", ROWS))
    assert list(m["approaches"]) == ["pterional", "endoscopic"]
    fd, ica, su = m["approaches"]["pterional"]
    assert fd == {"acronym": "FD", "name": "Frontal dura", "category": "Dura", "color": "#5db300", "key": 1}
    assert ica["color"].startswith("#") and len(ica["color"]) == 7  # auto colour
    assert ica["key"] == 2 and su["key"] is None
    assert su["category"] == "Instruments"  # free text, kept as written
    assert m["source"] == "m.xlsx" and len(m["version"]) == 8


def test_version_changes_only_with_content(tmp_path):
    a = read_master_xlsx(write_template(tmp_path / "a.xlsx", ROWS))
    b = read_master_xlsx(write_template(tmp_path / "b.xlsx", ROWS))
    c = read_master_xlsx(write_template(tmp_path / "c.xlsx", ROWS[:-1]))
    assert a["version"] == b["version"] != c["version"]


def test_auto_colours_are_stable_and_distinct(tmp_path):
    rows = [("p", f"T{i}", f"Tag {i}", "Other", None, None) for i in range(12)]
    m1 = read_master_xlsx(write_template(tmp_path / "a.xlsx", rows))
    m2 = read_master_xlsx(write_template(tmp_path / "b.xlsx", rows))
    colours = [t["color"] for t in m1["approaches"]["p"]]
    assert colours == [t["color"] for t in m2["approaches"]["p"]]
    assert len(set(colours)) == 12


@pytest.mark.parametrize("rows,message", [
    ([("p", "FD", "A", "Dura", None, None), ("p", "FD", "B", "Dura", None, None)], "duplicate"),
    ([("p", "FD", "A", "", None, None)], "category"),
    ([("p", "FD", "A", "Dura", "greenish", None)], "colour"),
    ([("", "FD", "A", "Dura", None, None)], "approach"),
    ([("p", "FD", "A", "Dura", None, 12)], "key"),
    ([("p", "FD", "A", "Dura", None, "x")], "key"),
    ([("p", "FD", "A", "Dura", None, 3), ("p", "TD", "B", "Dura", None, 3)], "key 3"),
])
def test_validation_errors_name_the_row(tmp_path, rows, message):
    with pytest.raises(MasterError, match=message) as e:
        read_master_xlsx(write_template(tmp_path / "m.xlsx", rows))
    assert "row" in str(e.value)


def test_missing_columns(tmp_path):
    with pytest.raises(MasterError, match="column"):
        read_master_xlsx(write_template(tmp_path / "m.xlsx", [("p", "FD")], header=("approach", "acronym")))


def test_key_and_color_columns_are_optional(tmp_path):
    m = read_master_xlsx(write_template(tmp_path / "m.xlsx", [("p", "FD", "Frontal dura", "Dura")],
                                        header=("approach", "acronym", "full name", "category")))
    assert m["approaches"]["p"][0]["key"] is None and m["approaches"]["p"][0]["color"]


def test_write_then_read_roundtrip(tmp_path):
    m = read_master_xlsx(write_template(tmp_path / "m.xlsx", ROWS))
    out = tmp_path / "out.xlsx"
    write_master_xlsx(m, out)
    again = read_master_xlsx(out)
    assert again["approaches"] == m["approaches"] and again["version"] == m["version"]


def test_convert_legacy_sheet_uses_cell_colours(tmp_path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["PROTOCOLLO PTERIONALE"])
    ws.append([1, "LABELLARE TUTTI I GIALLI"])
    ws.append(["Acronimo", "Struttura"])
    yellow = PatternFill("solid", fgColor="FFFFFF00")
    other = PatternFill("solid", fgColor="FF9BC2E6")
    for acr, name, fill in [("FD", "Frontal dura", yellow), ("Fo", "Forceps", other), ("AM", "Ala Minor", None)]:
        ws.append([acr, name, None, None, None, "ignored column F"])
        if fill:
            ws.cell(ws.max_row, 1).fill = fill
    path = tmp_path / "legacy.xlsx"
    wb.save(path)
    m = convert_legacy_sheet(path, approach="pterional")
    assert [(t["acronym"], t["name"], t["category"], t["key"]) for t in m["approaches"]["pterional"]] == [
        ("FD", "Frontal dura", "Targets", 1), ("Fo", "Forceps", "Instruments", None), ("AM", "Ala Minor", "Other", None)]


def test_apply_master_recolours_adds_and_reports_extra(tmp_path):
    m = read_master_xlsx(write_template(tmp_path / "m.xlsx", ROWS))
    project, _ = create_project("C", tmp_path / "s", tmp_path / "t", [],
                                tags=[("FD", "#000000"), ("dura", "#111111")])
    report = apply_master(project, m, "pterional")
    names = [t["name"] for t in project.tags]
    assert names == ["FD", "dura", "ICA", "Su"]  # existing first, never renamed or removed
    assert project.tags[0]["color"] == "#5db300"
    assert project.tags[1]["color"] == "#111111"  # not in the master: untouched
    assert report == {"added": ["ICA", "Su"], "recolored": ["FD"], "extra": ["dura"]}


def test_apply_master_unknown_approach(tmp_path):
    m = read_master_xlsx(write_template(tmp_path / "m.xlsx", ROWS))
    project, _ = create_project("C", tmp_path / "s", tmp_path / "t", [])
    with pytest.raises(MasterError, match="approach"):
        apply_master(project, m, "retrosigmoid")


def test_master_changes_is_a_dry_run(tmp_path):
    from prolabeller.labels import master_changes
    m = read_master_xlsx(write_template(tmp_path / "m.xlsx", ROWS))
    tags = [{"name": "FD", "color": "#000000"}]
    assert master_changes(tags, m, "pterional") == {"added": ["ICA", "Su"], "recolored": ["FD"], "extra": []}
    assert tags == [{"name": "FD", "color": "#000000"}]


def test_updating_to_a_newer_master(tmp_path):
    from prolabeller.labels import master_changes
    v1 = read_master_xlsx(write_template(tmp_path / "v1.xlsx", ROWS))
    v2_rows = [r for r in ROWS if r[1] != "Su"] + [("pterional", "Pi", "Pituitary stalk", "Other", "#123456", None)]
    v2 = read_master_xlsx(write_template(tmp_path / "v2.xlsx", v2_rows))
    project, _ = create_project("C", tmp_path / "s", tmp_path / "t", [])
    apply_master(project, v1, "pterional")
    assert master_changes(project.tags, v2, "pterional") == {"added": ["Pi"], "recolored": [], "extra": ["Su"]}
    apply_master(project, v2, "pterional")
    assert [t["name"] for t in project.tags] == ["FD", "ICA", "Su", "Pi"]  # Su dropped from the master: kept, flagged
    assert master_changes(project.tags, v2, "pterional") == {"added": [], "recolored": [], "extra": ["Su"]}


# ---- CSV / JSON masters and the template (M4) ----------------------------------------------
import json as _json

from prolabeller.labels import read_master, write_master_template


def _csv(path: Path, rows, sep=","):
    lines = [sep.join(("approach", "acronym", "full name", "category", "color", "key"))]
    lines += [sep.join("" if v is None else str(v) for v in r) for r in rows]
    path.write_text("﻿" + "\n".join(lines) + "\n", encoding="utf-8")  # Excel adds a BOM
    return path


def test_csv_master_gives_the_same_master_as_excel(tmp_path):
    xlsx = read_master(write_template(tmp_path / "m.xlsx", ROWS))
    csv = read_master(_csv(tmp_path / "m.csv", ROWS))
    assert csv["approaches"] == xlsx["approaches"] and csv["version"] == xlsx["version"]


def test_csv_with_semicolons(tmp_path):
    # Excel in Italian/European settings saves CSV with ";"
    m = read_master(_csv(tmp_path / "m.csv", ROWS, sep=";"))
    assert [t["acronym"] for t in m["approaches"]["pterional"]] == ["FD", "ICA", "Su"]


def test_json_rows_master(tmp_path):
    keys = ("approach", "acronym", "full name", "category", "color", "key")
    p = tmp_path / "m.json"
    p.write_text(_json.dumps([dict(zip(keys, r)) for r in ROWS]))
    assert read_master(p)["approaches"] == read_master(write_template(tmp_path / "m.xlsx", ROWS))["approaches"]


def test_json_master_is_validated_like_excel(tmp_path):
    p = tmp_path / "m.json"
    p.write_text(_json.dumps([{"approach": "pterional", "acronym": "FD", "category": "Dura", "key": 12}]))
    with pytest.raises(MasterError, match="key"):
        read_master(p)


def test_unknown_format(tmp_path):
    p = tmp_path / "m.txt"
    p.write_text("x")
    with pytest.raises(MasterError, match="xlsx, .csv or .json"):
        read_master(p)


def test_template_opens_as_a_valid_master(tmp_path):
    p = tmp_path / "template.xlsx"
    write_master_template(p)
    m = read_master(p)
    assert m["approaches"] and all(t["acronym"] for ts in m["approaches"].values() for t in ts)


# ---- human colours (M4) ---------------------------------------------------------------------
from prolabeller.labels import COLOR_NAMES, master_with_color


def test_colour_names_become_codes(tmp_path):
    rows = [("pterional", "FD", "Frontal dura", "Dura", "Light blue", 1), ("pterional", "ON", "Optic nerve", "Nerves", "red", 2)]
    m = read_master(write_template(tmp_path / "m.xlsx", rows))
    fd, on = m["approaches"]["pterional"]
    assert fd["color"] == COLOR_NAMES["light blue"] and on["color"] == COLOR_NAMES["red"]


def test_unknown_colour_name_lists_the_names(tmp_path):
    rows = [("pterional", "FD", "Frontal dura", "Dura", "fuchsia-ish", 1)]
    with pytest.raises(MasterError, match="light blue"):
        read_master(write_template(tmp_path / "m.xlsx", rows))


def test_recolouring_makes_a_new_version_and_keeps_the_rest(tmp_path):
    m = read_master(write_template(tmp_path / "m.xlsx", ROWS))
    m2 = master_with_color(m, "pterional", "FD", "#123456")
    assert m2["version"] != m["version"]
    assert m2["approaches"]["pterional"][0]["color"] == "#123456"
    assert m2["approaches"]["endoscopic"] == m["approaches"]["endoscopic"]
    assert m["approaches"]["pterional"][0]["color"] == "#5db300"  # the original is not modified
