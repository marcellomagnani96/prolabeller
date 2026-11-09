"""Read/write JSON exactly like VoTT does (``JSON.stringify(obj, null, 4)``).

Python's ``json`` module keeps dict insertion order, so a file that is loaded and
written back unchanged is byte-identical to the original. Never rebuild dicts
from scratch when editing VoTT files: change values in place.
"""

import json
from pathlib import Path
from typing import Any


def dumps(obj: Any) -> str:
    """Serialize like JSON.stringify(obj, null, 4): 4 spaces, raw unicode, no final newline."""
    return json.dumps(obj, indent=4, ensure_ascii=False)


def read_json(path: Path) -> Any:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def write_json(path: Path, obj: Any) -> None:
    """Write atomically (temp file + rename) so a crash never leaves a half-written project."""
    path = Path(path)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(dumps(obj), encoding="utf-8")
    tmp.replace(path)
