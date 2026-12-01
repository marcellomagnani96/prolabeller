# AI-06 · ProLabeller — map of the project

Labeling tool for intraoperative video (AENEAS), compatible with VoTT 2.2.0.

The project folder has two folders (layout decided on 2026-11-14):

| Folder    | What it is                                                              |
| --------- | ----------------------------------------------------------------------- |
| `human/`  | What you look at: plan, references, results, and later the built app    |
| `claude/` | What Claude works on: code, tests, scripts, specifications, commands     |

## human/

| Folder / file   | What it contains                                                       |
| --------------- | ---------------------------------------------------------------------- |
| `PLAN.md`       | Specification and milestones (M0–M4) with their status                 |
| `references/`   | Protocol (`Protocollo Parte B.pdf`), the label lists (`labels-master*.xlsx`) and the logo (`logo/`) |
| `mockups/`      | Visual trials to choose from (logo and Home, 2026-11-17)               |
| `results/`      | Created when a run produces something to look at (benchmarks, builds)  |
| `results/package/<date>_<version>/` | The installer (`.dmg`) to send to colleagues, with its release notes: only the latest, older versions are in GitHub Releases |

Every result is one folder, `results/<step>/<YYYY-MM-DD>_<test>/`: on top what you open first
(figures, reports, the built app), and `data/` for numbers and logs read by Claude.
Installers (`.dmg`) are never committed: they stay out of git and `results/package/` holds only the latest.

## claude/

| Folder / file   | What it contains                                                       |
| --------------- | ---------------------------------------------------------------------- |
| `COMMANDS.md`   | Every terminal command (setup, tests, app, SAM weights, benchmark)     |
| `app/`          | Electron desktop app (the interface)                                   |
| `engine/`       | Python engine (VoTT files, video, export, SAM)                         |
| `docs/`         | VoTT format contract, design specs and implementation plans per milestone |

At the top, besides the two folders, only `README.md` (the GitHub page), `LICENSE` (GNU GPL v3.0) and `CITATION.cff`
(how to cite): GitHub reads them only from there.

Patient data (videos, frames, real projects) never enter git and never live in this folder.
