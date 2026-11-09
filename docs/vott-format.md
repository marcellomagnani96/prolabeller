# VoTT 2.2.0 file format — compatibility contract

Reverse-engineered from the VoTT v2.2.0 sources (github.com/microsoft/VoTT, tag `v2.2.0`) and
verified against the AENEAS projects labelled with VoTT. ProLabeller must reproduce every rule below.

## Files in the target folder
| File | Content |
|---|---|
| `<project.name>.vott` | project (connections encrypted, tags, assets map *without* regions) |
| `<assetId>-asset.json` | one per frame asset that has been tagged: `{asset, regions, version}` |
| `vott-json-export/<project.name with whitespace→"-">-export.json` | export |
| `vott-json-export/<asset.name>.jpg` | exported frame images |

## JSON serialization
`JSON.stringify(obj, null, 4)`: 4-space indent, `": "` separator, non-ASCII written raw, **no trailing newline**.
Python equivalent, verified byte-identical on all AENEAS files:
`json.dumps(obj, indent=4, ensure_ascii=False)`. Key order must be preserved (load into dicts, never rebuild).

## Asset identity
- Path: `"file:" + encodeURI(path with "\" → "/")`, then `#`→`%23`, `?`→`%3F` (only for raw file paths).
  `encodeURI` leaves `A–Z a–z 0–9 ; , / ? : @ & = + $ - _ . ! ~ * ' ( ) #` unencoded, UTF-8 percent-escapes the rest (uppercase hex).
- Video asset: `id = md5(path)` hex, `name` = file name, `format` = extension, `type = 2`.
- Frame asset: `path = videoPath + "#t=" + ts`, `name = videoName + "#t=" + ts`, `id = md5(path)`, `type = 3`,
  `timestamp = ts`, `parent` = copy of the video asset.
  - Quirk: `format` = text after the **last** `.` of the name, cut at `?`/`#` → `"466667"` for `#t=80.466667`,
    `"mp4"` for `#t=8`, `"4"` for `#t=42.4`. Must be replicated.
- Timestamps: `ts = +(round(t / (1/fps)) * (1/fps)).toFixed(6)` printed as a JS number
  (`8`, `42.4`, `80.466667`, `0.066667`). Default `fps = 15`.

## Asset state
`1 = Visited`, `2 = Tagged` (0 = NotVisited). Types: `1 Image`, `2 Video`, `3 VideoFrame`.

## `.vott` top-level keys (in order)
`name, securityToken, sourceConnection, targetConnection, videoSettings{frameExtractionRate}, tags[{name,color}],
id, activeLearningSettings, exportFormat, version, lastVisitedAssetId, assets{id: asset}`.
- `securityToken` is the **name** of a token stored in the VoTT app settings; `providerOptions` of the
  connections and of `exportFormat` are `{"encrypted": <base64>}`.
- Encryption (`src/common/crypto.ts`): key = base64-decoded 32-byte secret; AES-256-CBC, PKCS7;
  IV = 24 random bytes (CryptoJS uses the first 16); payload = base64(JSON `{"ciphertext": hex, "iv": hex(24 bytes)}`).
- Local provider type: `localFileSystemProxy`, options `{folderPath}`.

## Region
`{id, type: "POLYGON"|"RECTANGLE", tags: [name], boundingBox: {height, width, left, top}, points: [{x, y}]}`
in pixel coordinates of `asset.size`.

## Export (`vottJson` provider, "Only tagged assets")
- `exportObject = {...project}` with `assets` replaced (same key position) by
  `{assetId: assetMetadata}` for project assets with `state == 2` and `type != 2`, in **reverse** `.vott`
  `assets` order (VoTT's `mapAsync` takes items with `Array.pop()`); then `sourceConnection`,
  `targetConnection`, `exportFormat` are deleted. A tagged asset without a metadata file exports with `regions: []`.
- In the export, each `asset.name` gets `".jpg"` appended (`case.mp4#t=80.466667.jpg`); everything else
  equals the `-asset.json` content.
- Images: the frame at `timestamp` drawn on a canvas at native size, `toBlob("image/jpeg", 1.0)`.
  Bytes cannot be identical across encoders; we guarantee same file name, same size, same frame.

## Which video frame is "the frame at t"
Chromium's `<video>` seek shows the **last frame starting strictly before `t`**, except when a **keyframe**
starts exactly at `t` (then that keyframe); `t = 0` → first frame. With 25 fps sources and the 15 fps grid,
`t` hits a frame start every 0.2 s, so this matters. Verified on all 151 AENEAS exported images
(PSNR ≥ 44.4 dB against our decode, colours included).
