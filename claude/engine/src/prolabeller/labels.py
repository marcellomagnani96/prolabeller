"""The label master: one file (Excel, CSV or JSON) with every label of every surgical approach.

Template (sheet ``labels``, header row anywhere, free text above it allowed):

    approach | acronym | full name | category | color | key
    pterional | FD | Frontal dura | Dura | #5db300 | 1

- ``category``: free text (Vessels, Dura, Bones, Brain, Instruments...); ProLabeller shows one
  group per category, in the order they first appear. Not used by VoTT or the export.
- ``color`` optional (``#rrggbb``); empty -> a fixed colour from a palette.
- ``key`` optional (1-9): default keyboard shortcut; each user can reassign keys in the app.
- The acronym is what goes into VoTT/the export (the model's class name).

The master is kept as a plain dict:
``{"name", "source", "version", "approaches": {approach: [{acronym, name, category, color, key}]}}``
where ``version`` is a hash of the content, so a project can record which master it used.
"""

import csv
import hashlib
import io
import json
import re
from pathlib import Path

import openpyxl
from openpyxl.styles import Font, PatternFill

from .vott.project import VottProject

COLUMNS = ("approach", "acronym", "full name", "category", "color", "key")
OPTIONAL_COLUMNS = ("color", "key")
_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
# Distinct colours that stay readable on surgical images (no pure reds/pinks first).
PALETTE = [
    "#5db300", "#00b7eb", "#ffb900", "#b146c2", "#00cc6a", "#ff8c00", "#4f6bed", "#e3008c",
    "#00b294", "#c19c00", "#8764b8", "#ff4343", "#0063b1", "#7a7574", "#bad80a", "#ea005e",
    "#2d7d9a", "#ca5010", "#498205", "#9a0089", "#038387", "#567c73", "#d13438", "#744da9",
]


# Colour names accepted in the master's "color" column (besides #rrggbb codes).
COLOR_NAMES = {
    "red": "#e81123", "dark red": "#a4262c", "orange": "#ff8c00", "yellow": "#ffb900", "light green": "#bad80a",
    "green": "#5db300", "dark green": "#107c10", "teal": "#00b294", "cyan": "#00b7eb", "light blue": "#4cc2ff",
    "blue": "#0063b1", "dark blue": "#003e92", "purple": "#8764b8", "violet": "#b146c2", "pink": "#e3008c",
    "magenta": "#ea005e", "brown": "#8e562e", "grey": "#7a7574", "gray": "#7a7574", "white": "#f2f2f2", "black": "#1f1f1f",
}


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


def read_master(path: Path) -> dict:
    """Read a label master from .xlsx, .csv (comma or semicolon) or .json (a list of rows with the same columns)."""
    path = Path(path)
    suffix = path.suffix.lower()
    if suffix == ".xlsx":
        return read_master_xlsx(path)
    if suffix == ".csv":
        text = path.read_text(encoding="utf-8-sig")
        sep = ";" if text.split("\n", 1)[0].count(";") > text.split("\n", 1)[0].count(",") else ","
        return _parse_rows(list(csv.reader(io.StringIO(text), delimiter=sep)), path)
    if suffix == ".json":
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as e:
            raise MasterError(f"not valid JSON: {e}") from e
        if not isinstance(data, list) or not all(isinstance(r, dict) for r in data):
            raise MasterError("a JSON master is a list of rows, e.g. [{\"approach\": \"pterional\", \"acronym\": \"FD\", ...}]")
        rows = [list(COLUMNS)] + [[r.get(c) for c in COLUMNS] for r in data]
        return _parse_rows(rows, path)
    raise MasterError(f"{path.name}: the label master must be an .xlsx, .csv or .json file")


def read_master_xlsx(path: Path) -> dict:
    path = Path(path)
    wb = openpyxl.load_workbook(path, data_only=True)
    ws = wb["labels"] if "labels" in wb.sheetnames else wb.worksheets[0]
    return _parse_rows(list(ws.iter_rows(values_only=True)), path)


def _parse_rows(rows: list, path: Path) -> dict:
    """Rows of a table (header row anywhere, free text above it allowed) -> master. Same rules for every format."""
    header_idx = next((i for i, r in enumerate(rows) if "acronym" in [_cell(c).lower() for c in r]), None)
    if header_idx is None:
        raise MasterError("no header row with an 'acronym' column")
    header = [_cell(c).lower() for c in rows[header_idx]]
    missing = [c for c in COLUMNS if c not in OPTIONAL_COLUMNS and c not in header]
    if missing:
        raise MasterError(f"missing column(s): {', '.join(missing)}")
    col = {c: header.index(c) for c in COLUMNS if c in header}

    approaches: dict[str, list[dict]] = {}
    for i, r in enumerate(rows[header_idx + 1:], start=header_idx + 2):
        get = lambda c: _cell(r[col[c]]) if c in col and col[c] < len(r) else ""  # noqa: E731
        acronym = get("acronym")
        if not acronym:
            continue
        approach, category, color, key_text = get("approach"), get("category"), get("color"), get("key")
        if not approach:
            raise MasterError(f"row {i}: missing approach for {acronym}")
        if not category:
            raise MasterError(f"row {i}: missing category for {acronym}")
        if color and color.strip().lower() in COLOR_NAMES:
            color = COLOR_NAMES[color.strip().lower()]
        if color and not _HEX.match(color):
            names = ", ".join(n for n in COLOR_NAMES if n != "gray")
            raise MasterError(f"row {i}: colour {color!r} is not a colour name ({names}) nor a code like #5db300")
        key = None
        if key_text:
            try:
                key = int(float(key_text))
            except ValueError:
                key = 0
            if not 1 <= key <= 9:
                raise MasterError(f"row {i}: key {key_text!r} must be a number from 1 to 9")
        tags = approaches.setdefault(approach, [])
        if any(t["acronym"] == acronym for t in tags):
            raise MasterError(f"row {i}: duplicate acronym {acronym!r} in approach {approach!r}")
        if key and any(t["key"] == key for t in tags):
            raise MasterError(f"row {i}: key {key} already used in approach {approach!r}")
        tags.append({"acronym": acronym, "name": get("full name") or acronym, "category": category,
                     "color": color.lower() if color else "", "key": key})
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
            ws.append([approach, t["acronym"], t["name"], t["category"], t["color"], t.get("key")])
            ws.cell(ws.max_row, 5).fill = PatternFill("solid", fgColor="FF" + t["color"].lstrip("#").upper())
    for letter, width in zip("ABCDEF", (14, 10, 44, 14, 10, 6)):
        ws.column_dimensions[letter].width = width
    help_ws = wb.create_sheet("how to edit")
    for line in [
        "One row per label and approach. Columns of the 'labels' sheet:",
        "approach - e.g. pterional, endoscopic, retrosigmoid",
        "acronym - what is written in VoTT and in the export (the class name of the model). Never rename it lightly.",
        "full name - shown when hovering the tag in ProLabeller",
        "category - free text, e.g. Vessels, Nerves, Dura, Bones, Brain, Instruments, Other (one group each in ProLabeller)",
        "color - optional, #rrggbb. Empty = automatic.",
        "key - optional, 1 to 9: default keyboard shortcut (each user can reassign keys in ProLabeller)",
    ]:
        help_ws.append([line])
    help_ws.column_dimensions["A"].width = 110
    wb.save(path)


def master_with_color(master: dict, approach: str, acronym: str, color: str) -> dict:
    """A copy of the master with one label recoloured; the version changes with the content."""
    if not _HEX.match(color):
        raise MasterError(f"colour {color!r} must look like #5db300")
    approaches = json.loads(json.dumps(master["approaches"]))
    tag = next((t for t in approaches.get(approach, []) if t["acronym"] == acronym), None)
    if tag is None:
        raise MasterError(f"no label {acronym!r} in approach {approach!r}")
    tag["color"] = color.lower()
    return {**master, "approaches": approaches, "version": _version(approaches)}


TEMPLATE_ROWS = [
    ("pterional", "FD", "Frontal dura", "Dura", "#5db300", 1),
    ("pterional", "ON", "Optic nerve", "Nerves", "light blue", 2),
    ("pterional", "ICA", "Internal carotid artery", "Vessels", "", 3),
    ("pterional", "Su", "Suction", "Instruments", "", None),
]


def write_master_template(path: Path) -> None:
    """An example master to start from: the right columns and a few rows to replace."""
    approaches: dict[str, list[dict]] = {}
    for approach, acronym, name, category, color, key in TEMPLATE_ROWS:
        approaches.setdefault(approach, []).append(
            {"acronym": acronym, "name": name, "category": category, "color": COLOR_NAMES.get(color, color), "key": key})
    write_master_xlsx(_finish(approaches, "template", "label master template"), Path(path))


def convert_legacy_sheet(path: Path, approach: str) -> dict:
    """Read the old free-form sheet (A=acronym, B=name; yellow -> "Targets" with keys 1..9, other fill -> "Instruments")."""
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
        key = None
        if rgb and rgb.upper().endswith("FFFF00"):
            category = "Targets"
            used = [t["key"] for t in tags if t["key"]]
            key = len(used) + 1 if len(used) < 9 else None
        elif fill.fill_type:
            category = "Instruments"
        else:
            category = "Other"
        tags.append({"acronym": acronym, "name": _cell(b.value) or acronym, "category": category, "color": "",
                     "key": key})
    if not tags:
        raise MasterError("no 'Acronimo' header followed by labels found")
    return _finish({approach: tags}, path.name, path.stem)


def master_changes(tags: list[dict], master: dict, approach: str) -> dict:
    """What applying the approach's labels would change in ``tags`` (a project's tags); changes nothing.

    ``added``: acronyms the project lacks; ``recolored``: acronyms whose colour differs from the master;
    ``extra``: project tags that are not in the master (kept as they are, flagged in the app).
    """
    if approach not in master["approaches"]:
        raise MasterError(f"approach {approach!r} not in the master ({', '.join(master['approaches'])})")
    wanted = master["approaches"][approach]
    by_name = {t["name"]: t for t in tags}
    known = {t["acronym"] for t in wanted}
    return {
        "added": [t["acronym"] for t in wanted if t["acronym"] not in by_name],
        "recolored": [t["acronym"] for t in wanted
                      if t["acronym"] in by_name and by_name[t["acronym"]]["color"] != t["color"]],
        "extra": [t["name"] for t in tags if t["name"] not in known],
    }


def apply_master(project: VottProject, master: dict, approach: str) -> dict:
    """Give the project the approach's labels: master colours on matching acronyms, missing ones added.

    Existing tags are never renamed or removed; tags not in the master are reported as ``extra``.
    Does not save: the caller saves the .vott (with the external-change guard).
    """
    report = master_changes(project.tags, master, approach)
    wanted = {t["acronym"]: t for t in master["approaches"][approach]}
    for t in project.tags:
        if t["name"] in report["recolored"]:
            t["color"] = wanted[t["name"]]["color"]
    project.tags.extend({"name": a, "color": wanted[a]["color"]} for a in report["added"])
    return report
