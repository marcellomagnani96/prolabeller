import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  STATE_TAGGED,
  type FrameInfo,
  type Master,
  type MasterReport,
  type Point,
  type PropagateMode,
  type PropagationPlan,
  type PropagationRun,
  type ProjectSummary,
  type Region,
  type SecurityToken,
  type SeedStatus,
} from "../../../shared/types";
import { ActivityMeter } from "../activity";
import { call, EngineError } from "../engine";
import { History, reviewBeforeEdit, reviewReplay, type Change, type PropagationChange } from "../history";
import { assignKey, defaultKeymap, resolveHotkeys, type Keymap } from "../keys";
import {
  bannerLabel, clampN, dialogBlocked, exportButtons, isAnchor, LONG_STRETCH, N_DEFAULT, nextToReview, parseN, reviewKey, setIntervalEnd, stripCells,
  type Filter, type Interval,
} from "../propagation";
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
import { masterFor } from "../../../shared/masters";
import { ApproachDialog, MasterUpdateDialog } from "./Labels";
import { PropagationBar } from "./PropagationBar";
import { ConfirmDialog, ProgressDialog, StructuresDialog } from "./PropagationDialogs";
import { ReviewStrip } from "./ReviewStrip";
import { TagPanel } from "./TagPanel";
import { Timeline } from "./Timeline";
import { TokenNotice } from "./TokenNotice";
import { Icon } from "../theme/Icon";
import { TOOL_TIPS } from "./Shortcuts";
import { command, onMenu, useCommandKeys, usePrefs, withKey } from "../prefs";
import { commandFor, comboOf } from "../commandKeys";
import { useTheme } from "../theme/ThemeContext";
import { onColor } from "../theme/theme";

interface Props {
  project: ProjectSummary;
  setProject: Dispatch<SetStateAction<ProjectSummary | null>>;
  masters: Master[]; // the label lists kept on this computer
  annotator: string;
  onClose: () => void;
}

type Provenance = Record<string, { tool: string; copied_from?: string; seed?: object }>;

// One shared empty list: an unlabelled frame must give the canvas the same `regions` on every render.
const NO_REGIONS: Region[] = [];

const NEW_TAG_COLORS = ["#00b7eb", "#ffb900", "#b146c2", "#00cc6a", "#ff8c00", "#4f6bed", "#e3008c", "#00b294"];

export function Editor({ project, setProject, masters, annotator, onClose }: Props) {
  const { theme } = useTheme();
  const { prefs } = usePrefs();
  const { keys, keyOf } = useCommandKeys();
  const [videoId, setVideoId] = useState<string>(project.videos[0]?.id ?? "");
  const [index, setIndex] = useState(0);
  const [showRegions, setShowRegions] = useState(true);
  const [tool, setTool] = useState<Tool>("select");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [toolTip, setToolTip] = useState<string | null>(null);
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
  const [tolerance, setTolerance] = useState(prefs.tolerance ?? TOLERANCE_DEFAULT);
  const [detail, setDetail] = useState(prefs.detail ?? DETAIL_DEFAULT);
  const [preview, setPreview] = useState<Point[][]>([]);
  const [reading, setReading] = useState(false);
  const seedReq = useRef(0);
  const waitMeter = useRef(new SamWaitMeter());
  const growAdjust = useRef(new AdjustmentCounter());
  const samUsed = useRef({ size: "", device: "" });
  const [propN, setPropN] = useState(N_DEFAULT); // the last valid N
  const [nText, setNText] = useState(String(N_DEFAULT)); // what is typed in the N field
  const nCancelled = useRef(false);
  const [interval, setInterval_] = useState<Interval>({ start: null, end: null });
  const [filter, setFilter] = useState<Filter>("all");
  type Ask = { mode: PropagateMode; params: Record<string, unknown>; plan: PropagationPlan; title: string };
  const [asking, setAsking] = useState<Ask | null>(null);
  const [longAsk, setLongAsk] = useState<Ask | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [undoAsk, setUndoAsk] = useState<PropagationChange | null>(null);
  const reviewing = useRef(false); // one accept/reject at a time (a held Enter must not send the same frame twice)

  useEffect(() => {
    // Tokens are known only for projects created with ProLabeller on this computer.
    window.settings.get().then((s) => {
      setToken(s.tokens.find((t) => t.name === project.security_token) ?? null);
      setKeymaps(s.keymaps ?? {});
      const n = clampN(s.propagateN ?? N_DEFAULT);
      setPropN(n);
      setNText(String(n));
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
    // your frames (and accepted/corrected ones): Shift+arrows and the timeline marks skip unchecked SAM frames
    () => [...framesByIndex.entries()].filter(([, f]) => f.state === STATE_TAGGED && isAnchor(f)).map(([i]) => i).sort((a, b) => a - b),
    [framesByIndex],
  );
  const current = framesByIndex.get(index) ?? null;
  const regions = overlay?.key === frameKey ? overlay.regions : current?.regions ?? NO_REGIONS;
  const cells = useMemo(() => stripCells(framesByIndex), [framesByIndex]);
  const unreviewed = useMemo(
    () => Object.values(project.frames).flat().filter((f) => f.review?.state === "todo").length,
    [project.frames],
  );
  const [exportAsk, setExportAsk] = useState(false);
  const review = current?.review ?? null;
  const anchorHere = isAnchor(current);
  // The interval and the review filter belong to one clip.
  useEffect(() => {
    setInterval_({ start: null, end: null });
    setFilter("all");
  }, [videoId]);

  // The list this project was created with (a newer version of it, if one was imported since).
  const master = useMemo(() => masterFor(masters, project), [masters, project]);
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

  const { frame, loadedKey, error } = useFrame(video?.exists ? videoId : null, t, total > 0);

  useEffect(() => setSelectedId(null), [frameKey]);
  // A region selected before SAM/Grow was chosen must not stay selected: nothing there can act on it, and it would
  // be a target for a stray Delete/Backspace later.
  useEffect(() => {
    if (tool === "sam" || tool === "grow") setSelectedId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  /** Runs an engine write after the saves already queued, and keeps later saves behind it: writes never overtake. */
  const enqueue = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const run = queue.current.then(work);
    queue.current = run.then(() => {}, () => {});
    return run;
  }, []);

  /** False when the change was refused (the project changed under us); true when applied or when there was nothing to change. */
  const applyChange = useCallback(
    (next: Region[], label: string, provenance: Provenance = {}): boolean => {
      if (conflict) {
        setHint("Reload the project first (it was changed by another program).");
        return false;
      }
      if (JSON.stringify(next) === JSON.stringify(regions)) return true; // nothing changed
      // on a propagated frame, undo must also bring back its review state (the engine marks the edit "corrected")
      const beforeReview = reviewBeforeEdit(review, overlay?.key === frameKey);
      history.current.push({ videoId, t, before: regions, after: next, label, beforeReview });
      setHistoryVersion((v) => v + 1);
      persist(videoId, t, next, provenance);
      return true;
    },
    [conflict, videoId, t, regions, review, overlay, frameKey, persist],
  );

  const replay = useCallback(
    async (c: Change | null, which: "before" | "after") => {
      if (!c) return;
      if (c.videoId !== videoId) setVideoId(c.videoId);
      setHistoryVersion((v) => v + 1);
      if (c.kind === "propagation") {
        try {
          const r = await enqueue(() => call<{ summary: ProjectSummary; removed: number }>("propagate_undo", { run_id: c.runId, annotator }));
          setProject(r.summary);
          setHint(`Propagation undone: ${r.removed} frames removed (frames you reviewed are kept).`);
        } catch (e) {
          history.current.push(c); // the undo failed: keep the entry, so the user can try again
          setHistoryVersion((v) => v + 1);
          handleError(e);
        }
        return;
      }
      setIndex(timeToIndex(c.t, fps));
      if (c.kind === "review") {
        const state = which === "before" ? c.beforeState : c.afterState;
        // undoing a reject brings its regions back; redoing it clears them again (the engine does that for "rejected")
        const restore = which === "before" && c.afterState === "rejected" ? c.beforeRegions : null;
        try {
          const r = await enqueue(() =>
            call<{ frame: FrameInfo }>("set_review_state", { video_id: c.videoId, t: c.t, state, annotator, regions: restore }));
          setProject((p) => (p ? withFrame(p, c.videoId, r.frame) : p));
        } catch (e) {
          handleError(e);
          return;
        }
      } else {
        const back = reviewReplay(c, which);
        if (!back) persist(c.videoId, c.t, c[which], {});
        else {
          // regions and review state in one ordered write: undoing the edit of a propagated frame leaves it propagated
          try {
            const r = await enqueue(() =>
              call<{ frame: FrameInfo }>("set_review_state", { video_id: c.videoId, t: c.t, ...back, annotator }));
            setProject((p) => (p ? withFrame(p, c.videoId, r.frame) : p));
          } catch (e) {
            handleError(e);
            return;
          }
        }
      }
      setHint(`${which === "before" ? "Undone" : "Redone"}: ${c.label}`);
    },
    [videoId, fps, persist, enqueue, annotator, handleError, setProject],
  );
  const undo = () => {
    const next = history.current.nextUndo;
    if (next?.kind === "propagation") {
      // ask first, in the user's own words; nothing is taken off the history until "Sì"
      const blocked = dialogBlocked(tool, seedPending);
      if (blocked) return setHint(blocked);
      return setUndoAsk(next);
    }
    void replay(history.current.undo(), "before");
  };
  const redo = () => void replay(history.current.redo(), "after");
  const confirmUndo = () => {
    const asked = undoAsk;
    setUndoAsk(null);
    if (!asked || history.current.nextUndo !== asked) return; // the history moved meanwhile: do nothing rather than the wrong step
    void replay(history.current.undo(), "before");
  };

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

  async function chooseApproach(approach: string, list: Master, note?: string) {
    setApproachAsked(true);
    try {
      const r = await call<{ summary: ProjectSummary; report: MasterReport }>("set_project_approach", { approach, master: list });
      setProject(r.summary);
      const extra = r.report.extra.length ? `\n⚠ Not in the master: ${r.report.extra.join(", ")}` : "";
      setToast({
        text: note ?? `${approach}: ${r.report.added.length} labels added, ${r.report.recolored.length} recoloured.${extra}`,
      });
    } catch (e) {
      handleError(e);
    }
  }

  // The project was set up with an older version of its label list than the one on this computer:
  // offer to bring it up to date (only once per opening; never renames or removes tags).
  useEffect(() => {
    if (masterChecked.current || !project.approach || !project.master) return;
    const approach = project.approach;
    if (!master) {
      masterChecked.current = true;
      setToast({ text: `⚠ No label list on this computer has the "${approach}" approach: import it from Home → Labels.`, error: true });
      return;
    }
    if (project.master.name === master.name && project.master.version === master.version) return;
    masterChecked.current = true;
    call<MasterReport>("preview_master", { approach, master })
      .then((r) => {
        if (r.added.length || r.recolored.length) setMasterUpdate(r);
        // Nothing changes in the project (e.g. only categories or keys changed): just record the new version.
        else void chooseApproach(approach, master, `Label list updated to ${master.version}: no label changes in this project.`);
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

  // ---- propagation (M3) ------------------------------------------------------------
  const go = useCallback((i: number) => setIndex(Math.max(0, Math.min(total - 1, i))), [total]);

  // ---- Home preview: a small copy of the last frame shown, saved when the editor closes --------
  const lastFrame = useRef(frame);
  lastFrame.current = frame;
  const previews = useRef(prefs.homePreviews);
  previews.current = prefs.homePreviews;
  useEffect(
    () => () => {
      const f = lastFrame.current;
      if (f && previews.current) void saveThumb(project.folder, f.jpeg_b64);
    },
    [project.folder],
  );

  // ---- playback (Space) --------------------------------------------------------------
  // Step to the next frame once the current one is on screen, keeping the pace of fps × speed when decoding allows.
  const lastStep = useRef(0);
  useEffect(() => {
    if (!playing) return;
    if (index >= total - 1 || progress !== null) {
      setPlaying(false);
      return;
    }
    if (loadedKey !== `${videoId}@${t}`) return; // wait until this frame is shown
    const period = 1000 / (fps * speed);
    const wait = Math.max(0, period - (performance.now() - lastStep.current));
    const id = window.setTimeout(() => {
      lastStep.current = performance.now();
      setIndex((i) => Math.min(total - 1, i + 1));
    }, wait);
    return () => window.clearTimeout(id);
  }, [playing, loadedKey, index, total, videoId, t, fps, speed, progress]);
  const togglePlay = useCallback(() => {
    lastStep.current = performance.now();
    setPlaying((p) => !p);
  }, []);

  // A short reminder of the chosen tool's gestures (the full list is in Shortcuts).
  const firstTool = useRef(true);
  useEffect(() => {
    if (firstTool.current) {
      firstTool.current = false;
      return;
    }
    if (!prefs.tipSeconds) return;
    setToolTip(TOOL_TIPS[tool] ?? null);
    const id = window.setTimeout(() => setToolTip(null), prefs.tipSeconds * 1000);
    return () => window.clearTimeout(id);
  }, [tool]);
  const fromReason = !video?.exists ? "Video not found" : samBlocked ? samBlocked
    : anchorHere ? null : "Go to one of your labelled frames to propagate from it";
  const tagsOf = (names: string[]) => project.tags.filter((tg) => names.includes(tg.name));

  async function askPropagation(mode: PropagateMode, params: Record<string, unknown>, title: string) {
    if (conflict) return setHint("Reload the project first (it was changed by another program).");
    if (!video?.exists) return setHint("Video not found");
    if (samBlocked) return setHint(samBlocked);
    const blocked = dialogBlocked(tool, seedPending);
    if (blocked) return setHint(blocked);
    try {
      await queue.current; // pending saves first: the engine plans from what is on disk
      let plan: PropagationPlan;
      try {
        plan = await call<PropagationPlan>("propagate_plan", { video_id: videoId, mode, ...params });
      } catch (e) {
        if (mode !== "frame") throw e;
        // the next frame is already yours: offer to add the ticked structures where they are missing
        plan = await call<PropagationPlan>("propagate_plan", { video_id: videoId, mode: "add", ...params }).catch(() => { throw e; });
        mode = "add";
        title = title.replace("Propagate", "Add structures");
      }
      if (plan.frames === 0) return setHint("Nothing to propagate here: the frames around are already yours or reviewed.");
      const ask = { mode, params, plan, title };
      if (mode === "interval" && plan.longest > (prefs.longInterval ?? LONG_STRETCH)) setLongAsk(ask);
      else setAsking(ask);
    } catch (e) {
      setHint((e as Error).message); // e.g. "Promote needs at least one region on this frame."
    }
  }

  async function runPropagation(mode: PropagateMode, params: Record<string, unknown>, tags: string[]) {
    setAsking(null);
    setProgress({ done: 0, total: 0 });
    const poll = window.setInterval(() => {
      call<{ done: number; total: number }>("propagate_progress")
        .then((p) => setProgress((cur) => (cur ? { done: p.done, total: p.total } : cur)))
        .catch(() => {});
    }, 200);
    try {
      const r = await call<PropagationRun>("propagate_start", { video_id: videoId, mode, tags, detail, ...params });
      if ("cancelled" in r) return setHint("Propagation cancelled: nothing changed.");
      const applied = await call<{ summary: ProjectSummary; written: number }>("propagate_apply", { run_id: r.run_id, annotator });
      setProject(applied.summary);
      history.current.push({ kind: "propagation", videoId, runId: r.run_id, frames: applied.written,
        label: `Propagate ${applied.written} frames` });
      setHistoryVersion((v) => v + 1);
      setToast({ text: `Propagated ${applied.written} frames · ${r.suspicious} suspicious · ${(r.ms / 1000).toFixed(1)} s` });
      const f: Filter = r.suspicious > 0 ? "sus" : "todo";
      setFilter(f);
      // the review opens on the first suspicious frame (or the first to review)
      const byIndex = new Map((applied.summary.frames[videoId] ?? []).map((fr) => [timeToIndex(fr.timestamp, fps), fr] as const));
      const first = nextToReview(stripCells(byIndex), -1, f);
      if (first !== null) go(first);
    } catch (e) {
      handleError(e);
      void refreshSeedStatus(); // a failed SAM load shows up as state "error"
    } finally {
      window.clearInterval(poll);
      setProgress(null);
    }
  }

  const propagateFrom = (direction: 1 | -1) =>
    fromReason ? setHint(fromReason)
      : void askPropagation("frame", { t, direction, n: propN }, `Propagate ${direction > 0 ? "forward" : "back"} · ${propN} frames`);

  const markInterval = (which: "start" | "end") => {
    if (interval[which] === index) return setInterval_({ start: null, end: null }); // same end again: clear
    const r = setIntervalEnd(interval, which, index, anchorHere);
    if (r.error) return setHint(r.error);
    setInterval_(r.interval);
  };

  const propagateInterval = () => {
    if (interval.start === null || interval.end === null) return setHint("Mark the start ([) and the end (]) first.");
    void askPropagation("interval", { t_start: indexToTime(interval.start, fps), t_end: indexToTime(interval.end, fps) },
      `Propagate interval · frames ${interval.start + 1}–${interval.end + 1}`);
  };

  const promote = () => void askPropagation("promote", { t }, "Promote & re-propagate");

  /** N is typed freely; it is clamped and remembered when the field loses focus (Enter and Escape blur it). */
  const commitN = () => {
    if (nCancelled.current) {
      nCancelled.current = false;
      setNText(String(propN)); // Escape: back to the last valid value
      return;
    }
    const v = parseN(nText, propN);
    setNText(String(v));
    if (v !== propN) {
      setPropN(v);
      void window.settings.setPropagateN(v);
    }
  };
  /** Leaves the N field: Enter keeps what was typed (the blur commits it), Escape gives it up. Touches refs only. */
  const leaveN = (input: HTMLElement, cancel: boolean) => {
    nCancelled.current = cancel;
    input.blur();
    nCancelled.current = false;
  };

  /** Sets the review state of the current frame; returns what it was before, or null when nothing was done. */
  async function setReview(state: "accepted" | "rejected") {
    if (!review) return null;
    if (conflict) {
      setHint("Reload the project first (it was changed by another program).");
      return null;
    }
    const before = { state: review.state, regions };
    try {
      const r = await enqueue(() => call<{ frame: FrameInfo }>("set_review_state", {
        video_id: videoId, t, state, annotator, regions: null, stats: meter.current.take(),
      }));
      setProject((p) => (p ? withFrame(p, videoId, r.frame) : p));
      return before;
    } catch (e) {
      handleError(e);
      return null;
    }
  }

  async function review_(state: "accepted" | "rejected") {
    if (reviewing.current) return;
    reviewing.current = true;
    try {
      const before = await setReview(state);
      if (!before) return;
      history.current.push({ kind: "review", videoId, t, beforeState: before.state, beforeRegions: before.regions,
        afterState: state, label: state === "accepted" ? "Accept frame" : "Reject frame" });
      setHistoryVersion((v) => v + 1);
      const after = cells.map((c) => (c.index === index ? { ...c, kind: state === "accepted" ? "acc" : "rej" } as const : c));
      const next = nextToReview(after, index, filter);
      if (next !== null) go(next);
      else if (filter === "sus") {
        setFilter("todo"); // no suspicious frame left: on to the others
        const other = nextToReview(after, index, "todo");
        if (other !== null) go(other);
      }
    } finally {
      reviewing.current = false;
    }
  }

  // ---- keyboard ------------------------------------------------------------------
  const latest = useRef({
    go, index, total, fps, taggedIndexes, hotkeys, undo, redo, copyForward, deleteSelected, pickTag,
    tool, seedActive, seedPending, commitSeed, resetSeed, undoSeedInput, samBlocked,
    propagateFrom, markInterval, review_, reviewKeyCtx: { tool, seedPending, selectedId, review }, keys,
    intervalSet: interval.start !== null || interval.end !== null, clearInterval: () => setInterval_({ start: null, end: null }),
  });
  latest.current = {
    go, index, total, fps, taggedIndexes, hotkeys, undo, redo, copyForward, deleteSelected, pickTag,
    tool, seedActive, seedPending, commitSeed, resetSeed, undoSeedInput, samBlocked,
    propagateFrom, markInterval, review_, reviewKeyCtx: { tool, seedPending, selectedId, review }, keys,
    intervalSet: interval.start !== null || interval.end !== null, clearInterval: () => setInterval_({ start: null, end: null }),
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      meter.current.input();
      if (document.querySelector(".modal-backdrop")) return; // a dialog handles its own keys
      const target = e.target as HTMLElement;
      if (target.matches(".prop-bar input") && (e.key === "Enter" || e.key === "Escape")) {
        leaveN(target, e.key === "Escape"); // N typed: give the keys (P, [ ]) back to the editor
        e.preventDefault();
        return;
      }
      if (target.closest("input, textarea, select")) return;
      const L = latest.current;
      const mod = e.metaKey || e.ctrlKey;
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
      // the command of this key, with the keys chosen in Settings → Keyboard
      const cmd = commandFor(L.keys, comboOf(e));
      const isDelete = !mod && (e.key === "Delete" || e.key === "Backspace");
      if (cmd === "accept" || cmd === "reject" || isDelete) {
        // a propagated frame still to review: the Accept key accepts it, the Reject key rejects it
        // (Delete on a region selected with Select deletes the region instead)
        const a = reviewKey(cmd, isDelete, L.reviewKeyCtx);
        if (a === "accept" || a === "reject") {
          e.preventDefault(); // a focused button must not be clicked again by the same key
          if (!e.repeat) void L.review_(a === "accept" ? "accepted" : "rejected"); // holding the key never reviews a run of frames
          return;
        }
        if (isDelete) {
          // SAM/Grow: take back the last input, and with none left do nothing; a region is deleted only with Select.
          const action = deleteKeyAction(L.tool, L.seedPending);
          if (action === "undo-seed-input") L.undoSeedInput();
          else if (action === "delete-region") L.deleteSelected();
          if (action !== "none") e.preventDefault();
        }
        return; // Accept/Reject on a frame that is not to review: nothing
      }
      if (mod) {
        const key = e.key.toLowerCase();
        if (e.key === "/") command("shortcuts");
        else if (key === "z" && e.shiftKey) L.redo();
        else if (key === "z") L.undo();
        else if (key === "y") L.redo();
        else return; // the menu's own shortcuts (⌘O, ⌘E…)
        e.preventDefault();
        return;
      }
      if (e.key === "Escape") {
        if (L.intervalSet) L.clearInterval();
        else setSelectedId(null);
        e.preventDefault();
        return;
      }
      if (/^[1-9]$/.test(e.key)) {
        const tag = L.hotkeys[Number(e.key) - 1];
        if (tag) (L.pickTag(tag), e.preventDefault());
        return;
      }
      if (!cmd) return;
      e.preventDefault();
      command(cmd); // the same path as the menu and the buttons
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- commands from the native menu (same code as the buttons and keys) -------------------
  const menuRef = useRef<(id: string) => void>(() => {});
  menuRef.current = (id: string) => {
    const L = latest.current;
    const neighbour = (dir: 1 | -1) => {
      const n = neighbourTagged(L.taggedIndexes, L.index, dir);
      if (n !== null) L.go(n);
    };
    const actions: Record<string, () => void> = {
      undo: L.undo, redo: L.redo, "copy-forward": () => L.copyForward(false), "copy-forward-active": () => L.copyForward(true),
      delete: L.deleteSelected, play: togglePlay,
      next: () => (setPlaying(false), L.go(L.index + 1)), prev: () => (setPlaying(false), L.go(L.index - 1)),
      "second-forward": () => (setPlaying(false), L.go(L.index + L.fps)), "second-back": () => (setPlaying(false), L.go(L.index - L.fps)),
      first: () => (setPlaying(false), L.go(0)), last: () => (setPlaying(false), L.go(L.total - 1)),
      "search-label": () => searchRef.current?.focus(),
      "next-labelled": () => (setPlaying(false), neighbour(1)), "prev-labelled": () => (setPlaying(false), neighbour(-1)),
      "propagate-forward": () => L.propagateFrom(1), "propagate-back": () => L.propagateFrom(-1),
      "interval-start": () => L.markInterval("start"), "interval-end": () => L.markInterval("end"),
      "propagate-interval": propagateInterval, promote,
      accept: () => void L.review_("accepted"), reject: () => void L.review_("rejected"),
      "toggle-labels": () => setShowRegions((x) => !x),
      export: exportClick, token: () => token && setShowToken(true),
      "tool:select": () => setTool("select"), "tool:polygon": () => setTool("polygon"), "tool:lasso": () => setTool("lasso"),
      "tool:grow": () => setTool("grow"),
      "tool:sam": () => (L.samBlocked ? setHint(`${L.samBlocked} — ${withKey("Grow", keyOf("tool:grow"))} still works.`) : setTool("sam")),
    };
    if (actions[id]) actions[id]();
    else if (id.startsWith("propagate-n:")) {
      const n = clampN(Number(id.slice(12)));
      setPropN(n);
      setNText(String(n));
    } else if (id.startsWith("sam-size:")) void chooseSamSize(id.slice(9));
  };
  useEffect(() => onMenu((id) => menuRef.current(id)), []);

  // ---- export / relink ---------------------------------------------------------------
  /** include: true = all frames, false = reviewed only, null = the choice remembered for this project. */
  async function doExport(include: boolean | null) {
    setExporting(true);
    try {
      await queue.current; // never export while a save is pending
      const r = await call<{ path: string; count: number; previous: string | null; excluded: number }>(
        "export", include === null ? {} : { include_unreviewed: include });
      const kept = r.previous ? `\nThe previous export was kept in ${r.previous}` : "";
      const none = r.count === 0 ? "\nNo frame is labelled yet, so the export contains only the JSON." : "";
      const left = r.excluded ? `\n${r.excluded} frames not reviewed were left out.` : "";
      // the engine remembers an explicit choice: the next export dialog offers it on Enter
      if (include !== null) setProject((p) => (p ? { ...p, export_unreviewed: include } : p));
      setToast({ text: `Exported ${r.count} labelled frames to ${r.path}${none}${left}${kept}` });
    } catch (e) {
      handleError(e);
    } finally {
      setExporting(false);
    }
  }

  /** Frames still to review: ask what to do with them, unless a dialog must not open now. */
  const exportClick = () => {
    if (unreviewed === 0) return void doExport(null);
    const blocked = dialogBlocked(tool, seedPending);
    if (blocked) return setHint(blocked);
    setExportAsk(true);
  };

  async function retrySam() {
    try {
      setSeedStatus(await call<SeedStatus>("seed_retry"));
    } catch (e) {
      setToast({ text: (e as Error).message, error: true });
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

  const tools = (
    <div className={theme.layoutTools === "top" ? "segmented" : "tool-rail"}>
      {(
        [
          ["select", "Select", "select"],
          ["polygon", "Polygon", "polygon"],
          ["lasso", "Lasso", "lasso"],
          ["sam", "SAM", "sam"],
          ["grow", "Grow", "grow"],
        ] as const
      ).map(([k, label, icon]) => {
        const off = k === "sam" && samBlocked !== null;
        return (
          <button key={k} className={tool === k ? "selected" : ""} disabled={off} onClick={() => setTool(k)}
            title={off ? samBlocked : withKey(label, keyOf(`tool:${k}`))}>
            <Icon name={icon} /> {label}
          </button>
        );
      })}
    </div>
  );

  const activeColor = project.tags.find((tg) => tg.name === activeTag)?.color;
  const nextUndo = history.current.nextUndo;
  const nextRedo = history.current.nextRedo;

  const frameBar = (
    <div className={`frame-banner ${regions.length ? "tagged" : ""}`}>
      <span className={`badge ${review ? ({ todo: "prop", accepted: "acc", corrected: "cor", rejected: "rej" } as const)[review.state] : regions.length ? "key" : ""}`}>
        {bannerLabel(current, regions.length > 0)}
      </span>
      <span>
        Frame <span className="num">{total ? index + 1 : 0} / {total}</span>
      </span>
      <span>t = <span className="num">{t.toFixed(2)}</span> s</span>
      <span><span className="num">{regions.length}</span> {regions.length === 1 ? "region" : "regions"}</span>
      <span className="spacer" />
      {overlay && <span className="saving">saving…</span>}
      <span className="muted">Active label</span>
      {activeTag ? (
        <span className="active-tag" style={{ background: activeColor, color: activeColor ? onColor(activeColor) : undefined }}>
          {activeTag}
        </span>
      ) : (
        <span className="active-tag none">No active label · press 1–9</span>
      )}
    </div>
  );

  return (
    <div className={`editor tools-${theme.layoutTools} tags-${theme.layoutTags}`}>
      <header className="toolbar">
        <div className="toolbar-left">
          <button className="small" onClick={onClose} title="Back to home (⇧⌘H)">
            <Icon name="home" /> Home
          </button>
          <button className="small ghost" onClick={() => command("settings")} title="Settings (⌘,)">
            <Icon name="settings" /> Settings
          </button>
        </div>
        <div className="toolbar-center">{theme.layoutTools === "top" && tools}</div>
        <div className="toolbar-right">
          {seedStatus?.state === "error" && (
            <button onClick={() => void retrySam()} title={seedStatus.error ?? ""}>
              <Icon name="retry" /> Retry SAM
            </button>
          )}
          <button onClick={() => copyForward(false)} title={`Copy the regions of the last labelled frame onto this one${keyOf("copy-forward") ? ` (${keyOf("copy-forward")})` : ""}${keyOf("copy-forward-active") ? `; ${keyOf("copy-forward-active")}: only the active label` : ""}`}>
            <Icon name="copy-forward" /> Copy
          </button>
          <button disabled={!nextUndo} onClick={undo} title={nextUndo ? `Undo: ${nextUndo.label} (⌘Z)` : "Undo (⌘Z)"}>
            <Icon name="undo" /> Undo
          </button>
          <button disabled={!nextRedo} onClick={redo} title={nextRedo ? `Redo: ${nextRedo.label} (⇧⌘Z)` : "Redo (⇧⌘Z)"}>
            <Icon name="redo" /> Redo
          </button>
          <button onClick={() => command("shortcuts")} title="All shortcuts (⌘/)">
            <Icon name="help" /> Help
          </button>
        </div>
      </header>

      {theme.layoutTools === "left" && tools}
      <ClipList project={project} selected={videoId} onSelect={(id) => (setVideoId(id), setIndex(0), setPlaying(false))} onRelink={relink}>
        <div className="project-card">
          <div className="project-title" title={project.folder}>{project.name}</div>
          <div className="project-row" title="Initials recorded with your regions">
            <span className="muted">Labeller</span> <span className="annotator">{annotator}</span>
          </div>
          <div className="project-row" title="Set of labels (approach) used by this project">
            <span className="muted">Label set</span> <span className="chip">{project.approach ?? "none"}</span>
          </div>
          {token && (
            <button onClick={() => setShowToken(true)} title="Security token needed to open this project in VoTT">
              <Icon name="token" /> VoTT token
            </button>
          )}
          <button className="primary" disabled={exporting} onClick={exportClick} title="VoTT JSON export, only labelled frames">
            <Icon name="export" /> {exporting ? "Exporting…" : "Export"}
          </button>
        </div>
      </ClipList>

      <main className="stage">
        {conflict && (
          <div className="conflict">
            This project was changed by another program (VoTT?) after ProLabeller opened it. Nothing was overwritten.
            <button className="primary" onClick={reload}>
              <Icon name="reload" /> Reload project
            </button>
          </div>
        )}
        {theme.frameBar === "top" && frameBar}
        <PropagationBar nText={nText} onNText={setNText} onNCommit={commitN}
          fromReason={fromReason} onForward={() => propagateFrom(1)} onBack={() => propagateFrom(-1)}
          interval={interval} onStart={() => markInterval("start")} onEnd={() => markInterval("end")}
          onRange={propagateInterval} busy={progress !== null} samReason={samBlocked} />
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
          </div>
        )}
        {!video?.exists ? (
          <div className="placeholder">
            Video not found on this computer.
            <button onClick={() => relink(videoId)}><Icon name="locate" /> Locate video…</button>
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
            suspicious={review?.state === "todo" && !!review.suspicious}
          />
        )}
        {review?.state === "todo" && review.suspicious && <div className="sus-flag"><Icon name="warning" /> Suspicious: {review.suspicious}</div>}
        {(hint ?? toolTip) && <div className="hint-bubble">{hint ?? toolTip}</div>}
        {error && <div className="error floating">{error}</div>}
        <Timeline total={total} index={index} fps={fps} tagged={taggedIndexes} onSeek={(i) => (setPlaying(false), go(i))}
          playing={playing} onPlay={togglePlay} speed={speed} onSpeed={setSpeed}
          range={interval.start !== null && interval.end !== null ? [interval.start, interval.end]
            : interval.start !== null ? [interval.start, interval.start] : interval.end !== null ? [interval.end, interval.end] : null} />
        {theme.frameBar === "bottom" && frameBar}
        <ReviewStrip defaultOpen={prefs.reviewOpen} cells={cells} current={index} filter={filter} onFilter={setFilter} onSeek={go}
          onAccept={() => void review_("accepted")} onReject={() => void review_("rejected")} onPromote={promote}
          canAccept={review?.state === "todo"} canReject={review?.state === "todo"}
          canPromote={!!review && regions.length > 0 && progress === null} />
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
        extra={
          <button className="small ghost" onClick={() => setShowRegions((x) => !x)} title={withKey("Show/hide labels on the video", keyOf("toggle-labels"))}>
            <Icon name={showRegions ? "hide" : "show"} /> {showRegions ? "Hide" : "Show"}
          </button>
        }
      />

      {masters.length > 0 && !project.approach && !approachAsked && (
        <ApproachDialog masters={masters} onChoose={(a, m) => void chooseApproach(a, m)} onSkip={() => setApproachAsked(true)} />
      )}
      {masterUpdate && master && project.master && project.approach && (
        <MasterUpdateDialog
          master={master}
          from={project.master.version}
          approach={project.approach}
          report={masterUpdate}
          onUpdate={() => {
            setMasterUpdate(null);
            void chooseApproach(project.approach!, master);
          }}
          onSkip={() => setMasterUpdate(null)}
        />
      )}
      {showToken && token && <TokenNotice token={token} onClose={() => setShowToken(false)} />}
      {longAsk && (
        <ConfirmDialog title="Long interval" confirm="Propagate anyway" cancel="Cancel"
          text={`The longest stretch has ${longAsk.plan.longest} frames (${(longAsk.plan.longest / fps).toFixed(1)} s). On long stretches the result may be less reliable.`}
          onCancel={() => setLongAsk(null)} onConfirm={() => { setAsking(longAsk); setLongAsk(null); }} />
      )}
      {asking && (
        <StructuresDialog title={asking.title}
          subtitle={asking.mode === "add"
            ? `${asking.plan.frames} frames, some already yours. Tick only the structures to add: they go only on frames that lack them, nothing already there is changed, and those frames go back to review.`
            : `${asking.plan.frames} frames. Untick the structures you do not want to propagate.`}
          tags={tagsOf(asking.plan.tags)} ticked={asking.plan.missing} onCancel={() => setAsking(null)}
          onConfirm={(tags) => void runPropagation(asking.mode, asking.params, tags)} />
      )}
      {progress && <ProgressDialog done={progress.done} total={progress.total} onCancel={() => void call("propagate_cancel").catch(() => {})} />}
      {undoAsk && (
        <ConfirmDialog title="Sei sicuro di voler annullare la propagazione?" danger
          text={`This propagation wrote ${undoAsk.frames} frames: those you have not reviewed yet will be removed. Frames you already reviewed stay as they are.`}
          confirm="Yes, undo propagation" cancel="No, keep it"
          onCancel={() => setUndoAsk(null)} onConfirm={confirmUndo} />
      )}
      {exportAsk && (() => {
        const b = exportButtons(project.export_unreviewed);
        const choose = (include: boolean) => { setExportAsk(false); void doExport(include); };
        return (
          <ConfirmDialog title="Export"
            text={`${unreviewed} propagated frames are not reviewed yet. Include them in the export?`}
            confirm={b.confirm} cancel={b.cancel}
            onConfirm={() => choose(b.confirmIncludes)} onCancel={() => choose(!b.confirmIncludes)}
            onEscape={() => choose(false)} />
        );
      })()}
      {toast && (
        <div className={`toast ${toast.error ? "error" : ""}`} onClick={() => setToast(null)}>
          {toast.text}
        </div>
      )}
    </div>
  );
}

/** Shrink a frame to a 480 px wide JPEG and keep it as the project's Home preview. */
async function saveThumb(folder: string, jpegB64: string) {
  const img = new Image();
  img.src = `data:image/jpeg;base64,${jpegB64}`;
  await img.decode();
  const w = 480;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = Math.round((img.height / img.width) * w);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  await window.settings.setThumb(folder, canvas.toDataURL("image/jpeg", 0.8).split(",")[1]);
}
