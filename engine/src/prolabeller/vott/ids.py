"""How VoTT 2.2.0 names and identifies assets (see docs/vott-format.md).

An *asset* is either a whole video (type 2) or a single frame of it (type 3).
Its ``id`` is the MD5 of its URI, so the same file path always gives the same id:
this is what lets VoTT and ProLabeller share the same project files.
"""

import copy
import hashlib
import math
from pathlib import Path
from urllib.parse import quote, unquote

ASSET_TYPE_VIDEO = 2
ASSET_TYPE_VIDEO_FRAME = 3
STATE_NOT_VISITED = 0
STATE_VISITED = 1
STATE_TAGGED = 2

# Characters that JavaScript's encodeURI() leaves untouched (besides letters/digits).
_ENCODE_URI_SAFE = ";,/?:@&=+$-_.!~*'()#"


def encode_file_uri(path: str) -> str:
    """Replicate VoTT's ``encodeFileURI(path, true)``."""
    encoded = quote(str(path).replace("\\", "/"), safe=_ENCODE_URI_SAFE)
    return "file:" + encoded.replace("#", "%23").replace("?", "%3F")


def file_uri_to_path(uri: str) -> Path:
    """Inverse of :func:`encode_file_uri` (also drops a ``#t=...`` frame suffix)."""
    if not uri.startswith("file:"):
        raise ValueError(f"not a file URI: {uri}")
    return Path(unquote(uri[len("file:"):].split("#", 1)[0]))


def asset_id(uri: str) -> str:
    return hashlib.md5(uri.encode("utf-8")).hexdigest()


def js_number(x: float) -> str:
    """Format a number the way JavaScript's ``String(x)`` does (8.0 -> "8")."""
    if float(x).is_integer():
        return str(int(x))
    return repr(float(x))


def snap_timestamp(t: float, fps: int = 15) -> float | int:
    """Snap ``t`` to the frame grid like VoTT: ``+(Math.round(t / step) * step).toFixed(6)``."""
    step = 1 / fps
    n = math.floor(t / step + 0.5)  # Math.round rounds halves up
    value = float(f"{n * step:.6f}")
    return int(value) if value.is_integer() else value


def _format_from_name(name: str) -> str:
    """VoTT's (quirky) format: text after the last '.', cut at '?' or '#'."""
    last = name.split(".")[-1]
    for sep in "?#":
        last = last.split(sep)[0]
    return last


def make_video_asset(file_path: Path, width: int, height: int) -> dict:
    """A video asset as stored in the ``.vott`` assets map (keys in VoTT's order)."""
    uri = encode_file_uri(str(file_path))
    name = Path(file_path).name
    return {
        "format": _format_from_name(name),
        "id": asset_id(uri),
        "name": name,
        "path": uri,
        "size": {"width": width, "height": height},
        "state": STATE_VISITED,
        "type": ASSET_TYPE_VIDEO,
    }


def make_frame_asset(video_asset: dict, t: float, fps: int = 15) -> dict:
    """A frame asset as stored in ``<id>-asset.json`` (keys in VoTT's order)."""
    ts = snap_timestamp(t, fps)
    suffix = "#t=" + js_number(ts)
    uri = video_asset["path"] + suffix
    name = video_asset["name"] + suffix
    return {
        "id": asset_id(uri),
        "format": _format_from_name(name),
        "state": STATE_VISITED,
        "type": ASSET_TYPE_VIDEO_FRAME,
        "name": name,
        "path": uri,
        "size": copy.deepcopy(video_asset["size"]),
        "parent": copy.deepcopy(video_asset),
        "timestamp": ts,
    }
