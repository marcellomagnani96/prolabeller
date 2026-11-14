# M1 — Assisted Manual Labelling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Label polygons in ProLabeller faster than in VoTT (tag-first drawing, lasso, vertex editing, copy-forward, undo/redo, autosave), with a shared label master and a light provenance/time log — every saved file still VoTT 2.2.0-compatible.

**Architecture:** The engine owns all writes. The UI edits the region list of one frame and sends it whole (`set_frame_regions`); the engine updates `.vott`, `<id>-asset.json` and the sidecar exactly the way VoTT's editor does. Undo/redo lives in the UI as a stack of per-frame snapshots, each applied through the same call. Before every write the engine checks the files were not modified by another program (VoTT) since it read them.

**Spec:** `../human/PLAN.md` · `docs/vott-format.md` · M0 plan.

## Decisions (grilling 2026-11-10)
- Label master = Excel template with fixed columns `approach · acronym · full name · category · color`; the current pterional sheet is converted to it (yellow → `target`, second colour → `instrument`, rest → `other`).
- Counter only: each tag shows how many frames of the clip contain it. No minimums in code or master.
- Existing projects: master colours applied to tags with the same acronym (on first save), tags not in the master flagged ⚠; never rename/delete tags.
- Tag first, then draw: sticky active tag (keys 1–9 = first nine `target` tags of the approach, or type to search). Retag = select region + key/click.
- Autosave on every change + Undo/Redo (toolbar arrows, Cmd+Z / Shift+Cmd+Z).
- Annotator = initials, asked at first launch, stored per machine.
- Copy-forward: `C` copies all regions of the last labelled frame before the current one; `Shift+C` only the selected region. Sidecar marks `copied` → `copied+edited`.
- A polygon with < 3 vertices is never created (VoTT blocks the whole frame on untagged/degenerate regions).

## VoTT write rules to reproduce (observed on a VoTT-labelled test project)
- Region: `{id (10 chars, shortid alphabet), type: "POLYGON", tags: [tag], boundingBox: {height, width, left, top} = exact min/max of points, points: [{x, y}]}`.
- Frame becomes tagged → frame asset `state 2` in `<id>-asset.json` and in `.vott`; new frame assets are appended to `.vott` `assets`.
- The parent video gets a metadata file `<videoId>-asset.json` `{asset: video(state 2), regions: [], version}` and `state 2` in `.vott`.
- All regions removed → frame `state 1`, metadata file kept with `regions: []`.

## Tasks
1. **Engine — frame editing** (`vott/edit.py`): `new_region_id()`, `make_region(tag, points)`, `set_frame_regions(project, video_id, t, regions)`; external-modification guard in `VottProject` (`ProjectChangedError`, `reload()`). Tests: VoTT replay of the test project layout; state transitions; guard.
2. **Engine — sidecar** (`sidecar.py`): `<name>.prolabeller.json` with `{format, approach, master: {name, version}, annotators, regions: {id: {by, tool, created, copied_from, edited}}, frames: {assetId: {by: {initials: {active_ms, edits, vertices}}}}, extra_tags}`; atomic writes; size stays small (aggregates only).
3. **Engine — label master** (`labels.py`): `read_master_xlsx(path) -> Master` (validation: duplicate acronyms per approach, missing columns, bad colours), `convert_legacy_sheet(path) -> Master`, `write_master_xlsx(master, path)`, `apply_master(project, master, approach)` (colours + add approach tags, report out-of-master). Dependency: `openpyxl`.
4. **Engine — RPC**: `set_frame_regions`, `reload_project`, `import_master`, `set_project_approach`, summary gains `approach`, `master`, `extra_tags`, per-region provenance.
5. **App — onboarding & Labels section**: initials prompt; Labels screen (import master `.xlsx`, browse approaches); New project asks approach; existing project without approach asks once.
6. **App — drawing & editing**: tools Select (S) / Polygon (P) / Lasso (L); Enter or click on first vertex closes, Backspace removes last vertex, Esc cancels; lasso simplified (Ramer–Douglas–Peucker); select, drag vertex, Alt-click delete vertex, click midpoint handle to add, Delete removes region; zoom (wheel) & pan (space-drag).
7. **App — workflow**: sticky tag + 1–9 + search; copy-forward; undo/redo; autosave via engine; conflict banner ("modified in VoTT — Reload"); `H` hides labels (V freed).
8. **App — tag panel**: grouped by category, frames-per-tag counter, ⚠ out-of-master, full name on hover.
9. **Acceptance**: draw in ProLabeller → open in VoTT (user); golden tests green; smoke screenshots; walkthrough.
