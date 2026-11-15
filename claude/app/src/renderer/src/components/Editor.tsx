import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  STATE_TAGGED,
  type FrameInfo,
  type Master,
  type MasterReport,
  type Point,
  type ProjectSummary,
  type Region,
  type SecurityToken,
  type SeedStatus,
} from "../../../shared/types";
import { ActivityMeter } from "../activity";
import { call, EngineError } from "../engine";
import { History, type Change } from "../history";
import { assignKey, defaultKeymap, resolveHotkeys, type Keymap } from "../keys";
import { copyRegions, lastLabelledBefore, makeRegion, withFrame, withPoints, withTag } from "../regions";
import {
  AdjustmentCounter, addInput, deleteKeyAction, DETAIL_DEFAULT, DETAIL_MAX, DETAIL_MIN, emptyPrompt, polygonsToRegions,
  removeLast, SamWaitMeter, samDisabledReason, samParams, samSeedInfo, TOLERANCE_DEFAULT, TOLERANCE_MAX, TOLERANCE_MIN,
  usableSamSize, type SamPrompt,
} from "../seed";
import { frameCount, indexToTime, neighbourTagged, timeToIndex } from "../timeline";
import { useFrame } from "../useFrame";
import { ClipList } from "./ClipList";
import { FrameCanvas, type CanvasSeedInput, type Tool } from "./FrameCanvas";
import { ApproachDialog, MasterUpdateDialog } from "./Labels";
import { TagPanel } from "./TagPanel";
import { Timeline } from "./Timeline";
import { TokenNotice } from "./TokenNotice";

interface Props {
  project: ProjectSummary;
  setProject: Dispatch<SetStateAction<ProjectSummary | null>>;
  master: Master | null;
  annotator: string;
  onClose: () => void;
}

type Provenance = Record<string, { tool: string; copied_from?: string; seed?: object }>;

// One shared empty list: an unlabelled frame must give the canvas the same `regions` on every render.
const NO_REGIONS: Region[] = [];

const NEW_TAG_COLORS = ["#00b7eb", "#ffb900", "#b146c2", "#00cc6a", "#ff8c00", "#4f6bed", "#e3008c", "#00b294"];

export function Editor({ project, setProject, master, annotator, onClose }: Props) {
  const [videoId, setVideoId] = useState<string>(project.videos[0]?.id ?? "");
  const [index, setIndex] = useState(0);
  const [showRegions, setShowRegions] = useState(true);
  const [tool, setTool] = useState<Tool>("select");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<{ key: string; regions: Region[] } | null>(null); // unsaved edit
  const [conflict, setConflict] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [token, setToken] = useState<SecurityToken | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [approachAsked, setApproachAsked] = useState(false);
  const [masterUpdate, setMasterUpdate] = useState<MasterReport | null>(null);
  const masterChecked = useRef(false);
  const [keymaps, setKeymaps] = useState<Record<string, Keymap>>({});
  const [, setHistoryVersion] = useState(0);
  const history = useRef(new History());
  const meter = useRef(new ActivityMeter());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const searchRef = useRef<HTMLInputElement>(null);
  const [seedStatus, setSeedStatus] = useState<SeedStatus | null>(null);
  const [samSize, setSamSize] = useState("auto");
  const [prompt, setPrompt] = useState<SamPrompt>(emptyPrompt);
  const [growSeed, setGrowSeed] = useState<Point | null>(null);
  const [tolerance, setTolerance] = useState(TOLERANCE_DEFAULT);
  const [detail, setDetail] = useState(DETAIL_DEFAULT);
  const [preview, setPreview] = useState<Point[][]>([]);
  const [reading, setReading] = useState(false);
  const seedReq = useRef(0);
  const waitMeter = useRef(new SamWaitMeter());
  const growAdjust = useRef(new AdjustmentCounter());
  const samUsed = useRef({ size: "", device: "" });

  useEffect(() => {
    // Tokens are known only for projects created with ProLabeller on this computer.
    window.settings.get().then((s) => {
      setToken(s.tokens.find((t) => t.name === project.security_token) ?? null);
      setKeymaps(s.keymaps ?? {});
    });
  }, [project.security_token]);

  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(null), 3500);
    return () => clearTimeout(timer);
  }, [hint]);

  const video = project.videos.find((v) => v.id === videoId) ?? null;
  const fps = project.fps;
  const total = video?.duration ? frameCount(video.duration, fps) : 0;
  const t = indexToTime(index, fps);
  const frameKey = `${videoId}@${t}`;
  const clipFrames = project.frames[videoId] ?? [];

  const framesByIndex = useMemo(() => {
    const m = new Map<number, FrameInfo>();
    for (const f of clipFrames) m.set(timeToIndex(f.timestamp, fps), f);
    return m;
  }, [clipFrames, fps]);
  const taggedIndexes = useMemo(
    () => [...framesByIndex.entries()].filter(([, f]) => f.state === STATE_TAGGED).map(([i]) => i).sort((a, b) => a - b),
    [framesByIndex],
  );
  const current = framesByIndex.get(index) ?? null;
  const regions = overlay?.key === frameKey ? overlay.regions : current?.regions ?? NO_REGIONS;

  const masterTags = master && project.approach ? master.approaches[project.approach] ?? null : null;
  // Personal shortcuts are per approach (or per project folder when it has none).
  const keyScope = project.approach ?? `project:${project.folder}`;
  const tagNames = useMemo(() => project.tags.map((t) => t.name), [project.tags]);
  const defaults = useMemo(() => defaultKeymap(masterTags, tagNames), [masterTags, tagNames]);
  const hotkeys = useMemo(() => resolveHotkeys(defaults, keymaps[keyScope], tagNames), [defaults, keymaps, keyScope, tagNames]);
  const assignTagKey = useCallback(
    (key: string, name: string) => {
      const next = assignKey(keymaps[keyScope] ?? defaults, key, name);
      setKeymaps((k) => ({ ...k, [keyScope]: next }));
      void window.settings.setKeymap(keyScope, next);
      setHint(key === "0" ? `${name}: no key` : `${name} is now on key ${key}`);
    },
    [keymaps, keyScope, defaults],
  );

  const { frame, error } = useFrame(video?.exists ? videoId : null, t, total > 0);

  useEffect(() => setSelectedId(null), [frameKey]);
  // A region selected before SAM/Grow was chosen must not stay selected: nothing there can act on it, and it would
  // be a target for a stray Delete/Backspace later.
  useEffect(() => {
    if (tool === "sam" || tool === "grow") setSelectedId(null);
  }, [tool]);

  // ---- saving ---------------------------------------------------------------
  const handleError = useCallback((e: unknown) => {
    if (e instanceof EngineError && e.code === "project_changed") setConflict(true);
    else setToast({ text: (e as Error).message, error: true });
    setOverlay(null);
  }, []);

  const persist = useCallback(
    (vid: string, ts: number, next: Region[], provenance: Provenance) => {
      const key = `${vid}@${ts}`;
      setOverlay({ key, regions: next });
      queue.current = queue.current.then(async () => {
        try {
          const r = await call<{ frame: FrameInfo }>("set_frame_regions", {
            video_id: vid,
            t: ts,
            regions: next,
            annotator,
            provenance,
            stats: meter.current.take(),
          });
          setProject((p) => (p ? withFrame(p, vid, r.frame) : p));
          setOverlay((o) => (o && o.regions === next ? null : o));
        } catch (e) {
          handleError(e);
        }
      });
    },
    [annotator, handleError, setProject],
  );

  /** False when the change was refused (the project changed under us); true when applied or when there was nothing to change. */
  const applyChange = useCallback(
    (next: Region[], label: string, provenance: Provenance = {}): boolean => {
      if (conflict) {
        setHint("Reload the project first (it was changed by another program).");
        return false;
      }
      if (JSON.stringify(next) === JSON.stringify(regions)) return true; // nothing changed
      history.current.push({ videoId, t, before: regions, after: next, label });
      setHistoryVersion((v) => v + 1);
      persist(videoId, t, next, provenance);
      return true;
    },
    [conflict, videoId, t, regions, persist],
  );

  const replay = useCallback(
    (c: Change | null, which: "before" | "after") => {
      if (!c) return;
      if (c.kind === "propagation" || c.kind === "review") return; // temporary: Task 13 replays these
      if (c.videoId !== videoId) setVideoId(c.videoId);
      setIndex(timeToIndex(c.t, fps));
      setHistoryVersion((v) => v + 1);
      persist(c.videoId, c.t, c[which], {});
      setHint(`${which === "before" ? "Undone" : "Redone"}: ${c.label}`);
    },
    [videoId, fps, persist],
  );
  const undo = () => replay(history.current.undo(), "before");
  const redo = () => replay(history.current.redo(), "after");

  async function reload() {
    try {
      const summary = await call<ProjectSummary>("reload_project");
      history.current.clear();
      setHistoryVersion((v) => v + 1);
      setOverlay(null);
      setConflict(false);
      setProject(summary);
    } catch (e) {
      handleError(e);
    }
  }

  // ---- editing actions ---------------------------------------------------------
  const pickTag = (name: string) => {
    const sel = regions.find((r) => r.id === selectedId);
    if (sel && tool === "select") {
      if (sel.tags[0] !== name) applyChange(regions.map((r) => (r.id === sel.id ? withTag(r, name) : r)), `Retag ${sel.tags[0]} → ${name}`);
    } else if (tool === "select") {
      setTool("polygon"); // tag first, then draw
    }
    setActiveTag(name);
  };

  const create = (points: Point[], how: "polygon" | "lasso") => {
    if (!activeTag) return;
    const region = makeRegion(activeTag, points);
    meter.current.addVertices(points.length);
    applyChange([...regions, region], `Draw ${activeTag}`, { [region.id]: { tool: how } });
  };

  const copyForward = (onlyActive: boolean) => {
    const source = lastLabelledBefore(clipFrames, t);
    if (!source) {
      setHint("No labelled frame before this one to copy from.");
      return;
    }
    if (onlyActive && !activeTag) {
      setHint("Choose a tag first: Shift+C copies only the regions of the active tag.");
      return;
    }
    const { regions: copies, copiedFrom } = copyRegions(source.regions, onlyActive ? activeTag! : undefined);
    if (copies.length === 0) {
      setHint(`No ${activeTag} region in the frame at ${source.timestamp} s.`);
      return;
    }
    const prov: Provenance = Object.fromEntries(copies.map((r) => [r.id, { tool: "copy", copied_from: copiedFrom[r.id] }]));
    applyChange([...regions, ...copies], `Copy ${copies.length} region(s) from ${source.timestamp} s`, prov);
    setTool("select");
    setHint(`Copied ${copies.length} region(s) from t = ${source.timestamp} s — drag the vertices that moved.`);
  };

  const deleteSelected = () => {
    const sel = regions.find((r) => r.id === selectedId);
    if (!sel) return;
    applyChange(regions.filter((r) => r.id !== sel.id), `Delete ${sel.tags[0]}`);
    setSelectedId(null);
  };

  async function addTag(name: string) {
    const used = new Set(project.tags.map((t) => t.color));
    const color = NEW_TAG_COLORS.find((c) => !used.has(c)) ?? "#9a9ea6";
    try {
      setProject(await call<ProjectSummary>("add_tag", { name, color }));
      setActiveTag(name);
    } catch (e) {
      handleError(e);
    }
  }

  async function chooseApproach(approach: string, note?: string) {
    setApproachAsked(true);
    try {
      const r = await call<{ summary: ProjectSummary; report: MasterReport }>("set_project_approach", { approach, master });
      setProject(r.summary);
      const extra = r.report.extra.length ? `\n⚠ Not in the master: ${r.report.extra.join(", ")}` : "";
      setToast({
        text: note ?? `${approach}: ${r.report.added.length} labels added, ${r.report.recolored.length} recoloured.${extra}`,
      });
    } catch (e) {
      handleError(e);
    }
  }

  // The project was set up with an older label master than the one imported on this computer:
  // offer to bring it up to date (only once per opening; never renames or removes tags).
  useEffect(() => {
    if (masterChecked.current || !master || !project.approach || !project.master) return;
    if (project.master.version === master.version) return;
    masterChecked.current = true;
    const approach = project.approach;
    if (!master.approaches[approach]) {
      setToast({ text: `⚠ The label master on this computer has no "${approach}" approach: labels left as they are.`, error: true });
      return;
    }
    call<MasterReport>("preview_master", { approach, master })
      .then((r) => {
        if (r.added.length || r.recolored.length) setMasterUpdate(r);
        // Nothing changes in the project (e.g. only categories or keys changed): just record the new version.
        else void chooseApproach(approach, `Label master updated to ${master.version}: no label changes in this project.`);
      })
      .catch(handleError);
  }, [master, project.approach, project.master, handleError]);

  // ---- seed tools (SAM, Grow) ---------------------------------------------------------
  // SAM status, and the size chosen on this computer.
  useEffect(() => {
    void (async () => {
      const s = await window.settings.get();
      let size = s.samSize ?? "auto";
      setSamSize(size);
      try {
        let status = await call<SeedStatus>("seed_status");
        const usable = usableSamSize(size, status.sizes);
        const removed = usable !== size; // the remembered model is no longer installed: use auto and remember that
        if (removed) {
          size = usable;
          setSamSize(size);
          void window.settings.setSamSize(size);
        }
        if (size !== "auto" || removed) status = await call<SeedStatus>("seed_configure", { size });
        setSeedStatus(status);
      } catch (e) {
        setToast({ text: (e as Error).message, error: true });
      }
    })();
  }, []);

  /** The engine's view of SAM (loading, error, device): after anything that may have changed it. */
  async function refreshSeedStatus() {
    try {
      setSeedStatus(await call<SeedStatus>("seed_status"));
    } catch {
      // the next successful call brings the state; the failure that led here is already shown
    }
  }

  async function chooseSamSize(size: string) {
    setSamSize(size);
    void window.settings.setSamSize(size);
    try {
      setSeedStatus(await call<SeedStatus>("seed_configure", { size }));
    } catch (e) {
      setToast({ text: (e as Error).message, error: true });
    }
  }

  const seedActive = tool === "sam" || tool === "grow";
  const samBlocked = samDisabledReason(seedStatus); // no weights, or weights that could not be loaded
  const seedPending = preview.length > 0 || prompt.inputs.length > 0 || growSeed !== null;
  const resetSeed = () => {
    seedReq.current++;
    setPrompt(emptyPrompt);
    setGrowSeed(null);
    setPreview([]);
    waitMeter.current.reset();
    growAdjust.current.reset();
  };
  useEffect(resetSeed, [frameKey, tool]);

  // While SAM is the tool, read every frame the user stops on. The call waits 150 ms, so
  // scrolling with the arrow keys does not queue one read per frame.
  useEffect(() => {
    if (tool !== "sam" || samBlocked || !video?.exists) return;
    let alive = true;
    const timer = setTimeout(() => {
      setReading(true);
      call<{ stale: boolean }>("seed_prepare", { video_id: videoId, t })
        .then(async (r) => {
          if (!r.stale && alive) setSeedStatus(await call<SeedStatus>("seed_status"));
        })
        .catch((e) => {
          if (alive) setToast({ text: (e as Error).message, error: true });
          void refreshSeedStatus(); // a failed load shows up as state "error": SAM is then disabled
        })
        .finally(() => alive && setReading(false));
    }, 150);
    return () => {
      alive = false;
      clearTimeout(timer);
      setReading(false);
    };
  }, [tool, frameKey, samBlocked, seedStatus?.size, video?.exists]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ask the engine for the preview; the latest request wins.
  useEffect(() => {
    if (tool !== "sam") return;
    if (prompt.inputs.length === 0) {
      seedReq.current++; // an older request still in flight must not bring a preview back
      return setPreview([]);
    }
    const req = ++seedReq.current;
    const t0 = performance.now();
    call<{ polygons: Point[][]; size: string; device: string }>("seed_sam", { video_id: videoId, t, ...samParams(prompt), detail })
      .then((r) => {
        if (req !== seedReq.current) return;
        waitMeter.current.reply(prompt, performance.now() - t0); // counts only when the prompt changed, not Detail
        samUsed.current = { size: r.size, device: r.device };
        // SAM just worked: an earlier load error no longer holds
        setSeedStatus((st) => (st && st.state === "error" ? { ...st, state: "ready", error: null, size: r.size, device: r.device } : st));
        setPreview(r.polygons);
        if (r.polygons.length === 0) setHint("SAM found nothing here — try another click or a box.");
      })
      .catch((e) => {
        if (req !== seedReq.current) return;
        setPreview([]); // never leave the preview of an earlier prompt standing for a prompt that failed
        setToast({ text: (e as Error).message, error: true });
        void refreshSeedStatus();
      });
  }, [prompt, detail]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (tool !== "grow" || !growSeed) return;
    const req = ++seedReq.current;
    call<{ polygons: Point[][] }>("seed_grow", { video_id: videoId, t, seed: [growSeed.x, growSeed.y], tolerance, detail })
      .then((r) => req === seedReq.current && setPreview(r.polygons))
      .catch((e) => {
        if (req !== seedReq.current) return;
        setPreview([]);
        setToast({ text: (e as Error).message, error: true });
      });
  }, [growSeed, tolerance, detail]); // eslint-disable-line react-hooks/exhaustive-deps

  const onSeed = (input: CanvasSeedInput) => {
    if (input.kind === "grow") {
      setGrowSeed(input.p);
      growAdjust.current.reset();
    } else setPrompt((pr) => addInput(pr, input));
  };

  const commitSeed = () => {
    if (preview.length === 0) return;
    if (!activeTag) {
      setHint("Pick a label first (1–9, click it, or / to search) — then press Enter.");
      return;
    }
    const regs = polygonsToRegions(preview, activeTag);
    const info =
      tool === "sam"
        ? { tool: "sam", seed: samSeedInfo(prompt, waitMeter.current.ms, samUsed.current.size, samUsed.current.device) }
        : { tool: "grow", seed: { tolerance, adjustments: growAdjust.current.count } };
    const applied = applyChange(
      [...regions, ...regs], `${tool === "sam" ? "SAM" : "Grow"} ${activeTag}`, Object.fromEntries(regs.map((r) => [r.id, info])),
    );
    if (applied) resetSeed(); // refused (project changed): keep the preview, nothing is lost
  };

  // The Tolerance slider counts as one "adjustment" per gesture (pointer down → up, or one keyboard step).
  const onTolerancePointerDown = () => {
    growAdjust.current.press();
    const done = new AbortController();
    const end = () => {
      growAdjust.current.release();
      done.abort();
    };
    window.addEventListener("pointerup", end, { signal: done.signal });
    window.addEventListener("pointercancel", end, { signal: done.signal });
  };

  const undoSeedInput = () => {
    if (tool === "sam") setPrompt((pr) => removeLast(pr));
    else resetSeed();
  };

  // ---- keyboard ------------------------------------------------------------------
  const go = useCallback((i: number) => setIndex(Math.max(0, Math.min(total - 1, i))), [total]);
  const latest = useRef({
    go, index, total, fps, taggedIndexes, hotkeys, undo, redo, copyForward, deleteSelected, pickTag,
    tool, seedActive, seedPending, commitSeed, resetSeed, undoSeedInput, samBlocked,
  });
  latest.current = {
    go, index, total, fps, taggedIndexes, hotkeys, undo, redo, copyForward, deleteSelected, pickTag,
    tool, seedActive, seedPending, commitSeed, resetSeed, undoSeedInput, samBlocked,
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      meter.current.input();
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      const L = latest.current;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      let handled = true;
      if (!mod && L.seedActive && L.seedPending) {
        if (e.key === "Enter") {
          L.commitSeed();
          e.preventDefault();
          return;
        }
        if (e.key === "Escape") {
          L.resetSeed();
          e.preventDefault();
          return;
        }
      }
      if (!mod && (e.key === "Backspace" || e.key === "Delete")) {
        // SAM/Grow: take back the last input, and with none left do nothing; a region is deleted only with Select.
        const action = deleteKeyAction(L.tool, L.seedPending);
        if (action === "undo-seed-input") L.undoSeedInput();
        else if (action === "delete-region") L.deleteSelected();
        if (action !== "none") e.preventDefault();
        return;
      }
      if (mod && key === "z" && e.shiftKey) L.redo();
      else if (mod && key === "z") L.undo();
      else if (mod && key === "y") L.redo();
      else if (mod) handled = false;
      else if (e.key === "ArrowRight" && e.shiftKey) {
        const n = neighbourTagged(L.taggedIndexes, L.index, +1);
        if (n !== null) L.go(n);
      } else if (e.key === "ArrowLeft" && e.shiftKey) {
        const n = neighbourTagged(L.taggedIndexes, L.index, -1);
        if (n !== null) L.go(n);
      } else if (e.key === "ArrowRight") L.go(L.index + 1);
      else if (e.key === "ArrowLeft") L.go(L.index - 1);
      else if (e.key === "PageDown") L.go(L.index + L.fps);
      else if (e.key === "PageUp") L.go(L.index - L.fps);
      else if (e.key === "Home") L.go(0);
      else if (e.key === "End") L.go(L.total - 1);
      else if (key === "s") setTool("select");
      else if (key === "p") setTool("polygon");
      else if (key === "l") setTool("lasso");
      else if (key === "a") {
        if (L.samBlocked) setHint(`${L.samBlocked} — Grow (G) still works.`);
        else setTool("sam");
      } else if (key === "g") setTool("grow");
      else if (key === "c") L.copyForward(e.shiftKey);
      else if (key === "h") setShowRegions((s) => !s);
      else if (e.key === "Escape") setSelectedId(null);
      else if (e.key === "/") searchRef.current?.focus();
      else if (/^[1-9]$/.test(e.key) && L.hotkeys[Number(e.key) - 1]) L.pickTag(L.hotkeys[Number(e.key) - 1]);
      else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- export / relink ---------------------------------------------------------------
  async function doExport() {
    setExporting(true);
    try {
      await queue.current; // never export while a save is pending
      const r = await call<{ path: string; count: number; previous: string | null }>("export");
      const kept = r.previous ? `\nThe previous export was kept in ${r.previous}` : "";
      const none = r.count === 0 ? "\nNo frame is labelled yet, so the export contains only the JSON." : "";
      setToast({ text: `Exported ${r.count} labelled frames to ${r.path}${none}${kept}` });
    } catch (e) {
      handleError(e);
    } finally {
      setExporting(false);
    }
  }

  async function relink(id: string) {
    const path = await window.dialogs.openVideo("Locate the video file");
    if (!path) return;
    try {
      const summary = await call<ProjectSummary>("relink_video", { video_id: id, path });
      await window.settings.rememberRelink(project.folder, id, path);
      setProject(summary);
    } catch (e) {
      handleError(e);
    }
  }

  const activeColor = project.tags.find((tg) => tg.name === activeTag)?.color;
  const nextUndo = history.current.nextUndo;
  const nextRedo = history.current.nextRedo;

  return (
    <div className="editor">
      <header className="toolbar">
        <button onClick={onClose} title="Back to home">
          ◂ Home
        </button>
        <span className="project-name">{project.name}</span>
        {project.approach && <span className="chip">{project.approach}</span>}
        <span className="divider" />
        <div className="segmented">
          {(
            [
              ["select", "Select", "S"],
              ["polygon", "Polygon", "P"],
              ["lasso", "Lasso", "L"],
              ["sam", "SAM", "A"],
              ["grow", "Grow", "G"],
            ] as const
          ).map(([k, label, keyName]) => {
            const off = k === "sam" && samBlocked !== null;
            return (
              <button key={k} className={tool === k ? "selected" : ""} disabled={off} onClick={() => setTool(k)}
                title={off ? samBlocked : `${label} (${keyName})`}>
                {label}
              </button>
            );
          })}
        </div>
        <button onClick={() => copyForward(false)} title="Copy the regions of the last labelled frame (C; Shift+C: only the active tag)">
          Copy ⇢
        </button>
        <span className="divider" />
        <button className="icon" disabled={!nextUndo} onClick={undo} title={nextUndo ? `Undo: ${nextUndo.label} (⌘Z)` : "Undo (⌘Z)"}>
          ↶
        </button>
        <button className="icon" disabled={!nextRedo} onClick={redo} title={nextRedo ? `Redo: ${nextRedo.label} (⇧⌘Z)` : "Redo (⇧⌘Z)"}>
          ↷
        </button>
        <span className="spacer" />
        <span className="annotator" title="Initials recorded with your regions">
          {annotator}
        </span>
        {token && (
          <button onClick={() => setShowToken(true)} title="Security token needed to open this project in VoTT">
            VoTT token
          </button>
        )}
        <button onClick={() => setShowRegions((s) => !s)} title="Show/hide labels (H)">
          {showRegions ? "Hide labels" : "Show labels"}
        </button>
        <button className="primary" disabled={exporting} onClick={doExport} title="VoTT JSON export, only labelled frames">
          {exporting ? "Exporting…" : "Export"}
        </button>
      </header>

      <ClipList project={project} selected={videoId} onSelect={(id) => (setVideoId(id), setIndex(0))} onRelink={relink} />

      <main className="stage">
        {conflict && (
          <div className="conflict">
            This project was changed by another program (VoTT?) after ProLabeller opened it. Nothing was overwritten.
            <button className="primary" onClick={reload}>
              Reload project
            </button>
          </div>
        )}
        <div className={`frame-banner ${regions.length ? "tagged" : ""}`}>
          <span className="badge">{regions.length ? "LABELLED" : "UNLABELLED"}</span>
          <span>
            Frame {total ? index + 1 : 0} / {total}
          </span>
          <span>t = {t} s</span>
          <span>{regions.length} regions</span>
          <span className="spacer" />
          {overlay && <span className="saving">saving…</span>}
          {activeTag ? (
            <span className="active-tag" style={{ borderColor: activeColor }}>
              <span className="swatch" style={{ background: activeColor }} /> {activeTag}
            </span>
          ) : (
            <span className="muted">no active tag</span>
          )}
        </div>
        {seedActive && (
          <div className="seed-bar">
            {tool === "sam" && (
              <span>
                {samBlocked
                  ? samBlocked
                  : reading
                    ? "Reading frame…"
                    : seedStatus?.state === "loading"
                      ? "Loading SAM…"
                      : seedStatus?.device
                        ? `SAM ${seedStatus.size} · ${seedStatus.device}${seedStatus.device === "cpu" ? " (slow mode)" : ""}`
                        : "SAM"}
              </span>
            )}
            <label>
              Detail <input type="range" min={DETAIL_MIN} max={DETAIL_MAX} value={detail}
                onChange={(e) => setDetail(Number(e.target.value))} onPointerUp={(e) => e.currentTarget.blur()} /> {detail}
            </label>
            {tool === "grow" && (
              <label>
                Tolerance <input type="range" min={TOLERANCE_MIN} max={TOLERANCE_MAX} value={tolerance}
                  onChange={(e) => {
                    setTolerance(Number(e.target.value));
                    if (growSeed) growAdjust.current.change();
                  }}
                  onPointerDown={onTolerancePointerDown} onPointerUp={(e) => e.currentTarget.blur()} /> {tolerance}
              </label>
            )}
            {tool === "sam" && seedStatus && seedStatus.sizes.length > 0 && (
              <select value={samSize} onChange={(e) => (void chooseSamSize(e.target.value), e.currentTarget.blur())}>
                {["auto", ...seedStatus.sizes].map((s) => (
                  <option key={s} value={s}>{s === "auto" ? "Model: auto" : `Model: ${s}`}</option>
                ))}
              </select>
            )}
            <span className="spacer" />
            <span className="muted">Enter confirm · Esc cancel · Backspace undo last</span>
          </div>
        )}
        {!video?.exists ? (
          <div className="placeholder">
            Video not found on this computer.
            <button onClick={() => relink(videoId)}>Locate video…</button>
          </div>
        ) : (
          <FrameCanvas
            frame={frame}
            width={video.width}
            height={video.height}
            regions={regions}
            tags={project.tags}
            showRegions={showRegions}
            tool={tool}
            activeTag={activeTag}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onCreate={create}
            onChangePoints={(id, points, label) =>
              applyChange(regions.map((r) => (r.id === id ? withPoints(r, points) : r)), label)
            }
            onNeedTag={() => setHint("Choose a tag first (1–9, click it, or / to search) — then draw.")}
            onInput={() => meter.current.input()}
            seed={{ inputs: prompt.inputs, growSeed, preview }}
            onSeed={onSeed}
          />
        )}
        {hint && <div className="hint-bubble">{hint}</div>}
        {error && <div className="error floating">{error}</div>}
        <Timeline total={total} index={index} tagged={taggedIndexes} onSeek={go} />
        <div className="shortcuts">
          {tool === "polygon"
            ? "Polygon: click vertices · click the first vertex or Enter to close · Backspace removes last · Esc cancels"
            : tool === "sam"
              ? "SAM: click = part of it · ⌥+click = not part of it · drag = box · Enter confirms with the active label"
              : tool === "grow"
                ? "Grow: click inside the structure · Tolerance slider widens/narrows · Enter confirms"
                : tool === "lasso"
                  ? "Lasso: hold the mouse and draw the outline, release to close"
                  : "Select: click a region · drag vertices · drag the small dots to add one · Alt+click deletes a vertex · Delete removes the region"}
          {"  ·  ←/→ frame · Shift+←/→ labelled · C copy · 1–9 tag · wheel zoom · Space+drag pan · F fit · ⌘Z undo"}
        </div>
      </main>

      <TagPanel
        ref={searchRef}
        tags={project.tags}
        masterTags={masterTags}
        frames={clipFrames}
        regions={regions}
        activeTag={activeTag}
        hotkeys={hotkeys}
        onPick={pickTag}
        onAdd={addTag}
        onAssignKey={assignTagKey}
      />

      {master && !project.approach && !approachAsked && (
        <ApproachDialog master={master} onChoose={chooseApproach} onSkip={() => setApproachAsked(true)} />
      )}
      {masterUpdate && master && project.master && project.approach && (
        <MasterUpdateDialog
          master={master}
          from={project.master.version}
          approach={project.approach}
          report={masterUpdate}
          onUpdate={() => {
            setMasterUpdate(null);
            void chooseApproach(project.approach!);
          }}
          onSkip={() => setMasterUpdate(null)}
        />
      )}
      {showToken && token && <TokenNotice token={token} onClose={() => setShowToken(false)} />}
      {toast && (
        <div className={`toast ${toast.error ? "error" : ""}`} onClick={() => setToast(null)}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
