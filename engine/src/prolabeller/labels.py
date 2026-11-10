"""The label master: one Excel file with every label of every surgical approach.

Template (sheet ``labels``, header row anywhere, free text above it allowed):

    approach | acronym | full name | category | color
    pterional | FD | Frontal dura | target | #5db300

- ``category``: ``target`` (anatomy to label), ``instrument`` or ``other``.
- ``color`` optional (``#rrggbb``); empty -> a fixed colour from a palette.
- The acronym is what goes into VoTT/the export (the model's class name).

The master is kept as a plain dict:
``{"name", "source", "version", "approaches": {approach: [{acronym, name, category, color}]}}``
where ``version`` is a hash of the content, so a project can record which master it used.
"""

import hashlib
import json
import re
from pathlib import Path

import openpyxl
from openpyxl.styles import Font, PatternFill

from .vott.project import VottProject

CATEGORIES = ("target", "instrument", "other")
COLUMNS = ("approach", "acronym", "full name", "category", "color")
_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
# Distinct colours that stay readable on surgical images (no pure reds/pinks first).
PALETTE = [
    "#5db300", "#00b7eb", "#ffb900", "#b146c2", "#00cc6a", "#ff8c00", "#4f6bed", "#e3008c",
    "#00b294", "#c19c00", "#8764b8", "#ff4343", "#0063b1", "#7a7574", "#bad80a", "#ea005e",
    "#2d7d9a", "#ca5010", "#498205", "#9a0089", "#038387", "#567c73", "#d13438", "#744da9",
]


class MasterError(Exception):
    pass


def _version(approaches: dict) -> str:
    return hashlib.sha1(json.dumps(approaches, sort_keys=True).encode()).hexdigest()[:8]


def _finish(approaches: dict[str, list[dict]], source: str, name: str) -> dict:
    for tags in approaches.values():
        used = {t["color"] for t in tags if t["color"]}
        free = (c for c in PALETTE if c not in used)
        for t in tags:
            if not t["color"]:
                t["color"] = next(free, "#9a9ea6")
    return {"name": name, "source": source, "version": _version(approaches), "approaches": approaches}


def _cell(v) -> str:
    return "" if v is None else str(v).strip()


def read_master_xlsx(path: Path) -> dict:
    path = Path(path)
    wb = openpyxl.load_workbook(path, data_only=True)
    ws = wb["labels"] if "labels" in wb.sheetnames else wb.worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    header_idx = next((i for i, r in enumerate(rows) if "acronym" in [_cell(c).lower() for c in r]), None)
    if header_idx is None:
        raise MasterError("no header row with an 'acronym' column")
    header = [_cell(c).lower() for c in rows[header_idx]]
    missing = [c for c in COLUMNS if c != "color" and c not in header]
    if missing:
        raise MasterError(f"missing column(s): {', '.join(missing)}")
    col = {c: header.index(c) for c in COLUMNS if c in header}

    approaches: dict[str, list[dict]] = {}
    for i, r in enumerate(rows[header_idx + 1:], start=header_idx + 2):
        get = lambda c: _cell(r[col[c]]) if c in col and col[c] < len(r) else ""  # noqa: E731
        acronym = get("acronym")
        if not acronym:
            continue
        approach, category, color = get("approach"), get("category").lower(), get("color")
        if not approach:
            raise MasterError(f"row {i}: missing approach for {acronym}")
        if category not in CATEGORIES:
            raise MasterError(f"row {i}: category {category!r} must be one of {', '.join(CATEGORIES)}")
        if color and not _HEX.match(color):
            raise MasterError(f"row {i}: colour {color!r} must look like #5db300")
        tags = approaches.setdefault(approach, [])
        if any(t["acronym"] == acronym for t in tags):
            raise MasterError(f"row {i}: duplicate acronym {acronym!r} in approach {approach!r}")
        tags.append({"acronym": acronym, "name": get("full name") or acronym, "category": category,
                     "color": color.lower() if color else ""})
    if not approaches:
        raise MasterError("the master contains no labels")
    return _finish(approaches, path.name, path.stem)


def write_master_xlsx(master: dict, path: Path) -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "labels"
    ws.append(list(COLUMNS))
    for c in ws[1]:
        c.font = Font(bold=True)
    for approach, tags in master["approaches"].items():
        for t in tags:
            ws.append([approach, t["acronym"], t["name"], t["category"], t["color"]])
            ws.cell(ws.max_row, 5).fill = PatternFill("solid", fgColor="FF" + t["color"].lstrip("#").upper())
    for letter, width in zip("ABCDE", (14, 10, 44, 12, 10)):
        ws.column_dimensions[letter].width = width
    help_ws = wb.create_sheet("how to edit")
    for line in [
        "One row per label and approach. Columns of the 'labels' sheet:",
        "approach - e.g. pterional, endoscopic, retrosigmoid",
        "acronym - what is written in VoTT and in the export (the class name of the model). Never rename it lightly.",
        "full name - shown when hovering the tag in ProLabeller",
        "category - target (anatomy), instrument or other",
        "color - optional, #rrggbb. Empty = automatic.",
    ]:
        help_ws.append([line])
    help_ws.column_dimensions["A"].width = 110
    wb.save(path)


def convert_legacy_sheet(path: Path, approach: str) -> dict:
    """Read the old free-form sheet (columns A=acronym, B=name; yellow = target, other fill = instrument)."""
    path = Path(path)
    ws = openpyxl.load_workbook(path).worksheets[0]
    tags, started = [], False
    for row in ws.iter_rows(max_col=2):
        a, b = row
        if not started:
            started = _cell(a.value).lower() == "acronimo"
            continue
        acronym = _cell(a.value)
        if not acronym:
            continue
        fill = a.fill
        rgb = fill.fgColor.rgb if fill.fill_type and fill.fgColor.type == "rgb" else None
        if rgb and rgb.upper().endswith("FFFF00"):
            category = "target"
        elif fill.fill_type:
            category = "instrument"
        else:
            category = "other"
        tags.append({"acronym": acronym, "name": _cell(b.value) or acronym, "category": category, "color": ""})
    if not tags:
        raise MasterError("no 'Acronimo' header followed by labels found")
    return _finish({approach: tags}, path.name, path.stem)


def apply_master(project: VottProject, master: dict, approach: str) -> dict:
    """Give the project the approach's labels: master colours on matching acronyms, missing ones added.

    Existing tags are never renamed or removed; tags not in the master are reported as ``extra``.
    Does not save: the caller saves the .vott (with the external-change guard).
    """
    if approach not in master["approaches"]:
        raise MasterError(f"approach {approach!r} not in the master ({', '.join(master['approaches'])})")
    wanted = master["approaches"][approach]
    by_name = {t["name"]: t for t in project.tags}
    report = {"added": [], "recolored": [], "extra": []}
    for t in wanted:
        existing = by_name.get(t["acronym"])
        if existing is None:
            project.tags.append({"name": t["acronym"], "color": t["color"]})
            report["added"].append(t["acronym"])
        elif existing["color"] != t["color"]:
            existing["color"] = t["color"]
            report["recolored"].append(t["acronym"])
    known = {t["acronym"] for t in wanted}
    report["extra"] = [t["name"] for t in project.tags if t["name"] not in known]
    return report
