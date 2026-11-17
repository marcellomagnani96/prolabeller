<p align="center">
  <img src="claude/app/build/icon.png" alt="ProLabeller" width="128">
</p>

<h1 align="center">ProLabeller</h1>

<p align="center">Labelling software for AI training data, made for intraoperative video.</p>

---

ProLabeller is a desktop app to outline anatomical structures and instruments in surgical videos, frame by frame,
and export the result as a dataset for training AI models. It reads and writes VoTT 2.2 projects, so existing VoTT
projects open as they are and every export stays compatible.

## What it does

- **Draw** regions with Polygon and Lasso, or let the AI do it: **SAM 2.1** outlines a structure from a click,
  **Grow** fills it from a seed point.
- **Propagate** labels to the next frames, or fill an interval between two labelled frames, then **review** the
  result frame by frame (accept, reject, correct).
- **Label masters**: the list of structures for each surgical approach, from an Excel, CSV or JSON file, with
  versions, so a whole team names every structure the same way.
- Native macOS app (Apple Silicon), with keyboard shortcuts for every command and a guided tour.

Patient data never leave your computer: videos and projects stay in your folders, and the app opens no network
connection.

## Status

In development. Installers for macOS and Windows are coming; until then the app runs from source (see
[`claude/COMMANDS.md`](claude/COMMANDS.md)).

## Repository

| Folder | Contents |
| --- | --- |
| [`human/`](human/) | Plan, references, results |
| [`claude/`](claude/) | Source code: the Electron app (`app/`) and the Python engine (`engine/`), tests, commands |

## Licence

[GNU General Public License v3.0](LICENSE). If you use ProLabeller in your research, please cite it (see
[`CITATION.cff`](CITATION.cff), or "Cite this repository" on GitHub).

## Authors

Marcello Magnani and Luca Zanuttini.
