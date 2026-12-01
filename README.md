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

## Install (Mac)

You receive `ProLabeller-<version>.dmg` as a shared link (repository members can also use the
[Releases page](../../releases)). Everything is in the installer (the app, Python, the AI models), nothing else to download.

**Requirements.** Mac with an Apple M chip (M1 or later), macOS 14 (Sonoma) or later, about 4 GB of free disk space
(2.5 GB for the app, plus the 1.5 GB installer while installing). No internet needed.

**Install.**
1. Open the `.dmg` and drag **ProLabeller** onto **Applications**.
2. Open ProLabeller from Applications. The first time, macOS says it cannot verify the developer and that
   ProLabeller was not opened (the app is not signed with an Apple certificate). Open
   **System Settings → Privacy & Security**, scroll down to the message about ProLabeller, click **Open Anyway**,
   then confirm with your password or Touch ID. You do this once.
3. To update, install the new version over the old one: projects and settings stay.

In the app, **ProLabeller → Third-Party Licences…** lists the software it includes, and **Help → Show Log Files**
opens the folder with the log.

**If something goes wrong.** Help → **Show Log Files** opens the folder with `prolabeller.log`; send that file to
the authors (Marcello Magnani). The log contains no images, but it may contain file paths and video file names: check them before
sending if the names identify patients.

**Uninstall.** Drag ProLabeller from Applications to the Bin. Settings stay in
`~/Library/Application Support/ProLabeller` (delete that folder too to remove everything). Your projects are never
touched.

## Status

In development. The Mac installer (Apple Silicon) is described above; a Windows installer is coming. To run the app
from source, see [`claude/COMMANDS.md`](claude/COMMANDS.md).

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
