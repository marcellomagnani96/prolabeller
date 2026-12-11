// Settings (⌘, · ProLabeller menu · gear button): everything the user can change, in one window.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Master } from "../../../shared/types";
import { clampN, N_DEFAULT } from "../propagation";
import { command, DEFAULT_PREFS, usePrefs } from "../prefs";
import { DETAIL_MAX, DETAIL_MIN, TOLERANCE_MAX, TOLERANCE_MIN } from "../seed";
import { Icon, type IconName } from "../theme/Icon";
import { PALETTES, TEXT_SIZES, textSizeOf } from "../theme/theme";
import { useTheme } from "../theme/ThemeContext";
import { KeyboardKeys } from "./KeyboardKeys";

export type Section = "appearance" | "labelling" | "review" | "keyboard" | "profile" | "advanced";
const SECTIONS: [Section, string, IconName][] = [
  ["appearance", "Appearance", "palette"],
  ["labelling", "Labelling", "sam"],
  ["review", "Review", "accept"],
  ["keyboard", "Keyboard", "keyboard"],
  ["profile", "Profile", "user"],
  ["advanced", "Advanced", "settings"],
];
const SAM_SIZES: [string, string][] = [["auto", "Automatic (best for this computer)"], ["large", "Large (most precise)"], ["base_plus", "Base+ (faster)"]];

interface Props {
  onClose: () => void;
  annotator: string | null;
  onAnnotator: (initials: string) => void;
  masters: Master[];
  initialSection?: Section;
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="set-row">
      <div>
        <div>{label}</div>
        {hint && <div className="hint small">{hint}</div>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="segmented">
      {options.map(([v, label]) => (
        <button key={v} className={value === v ? "selected" : ""} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  );
}

export function Settings({ onClose, annotator, onAnnotator, masters, initialSection = "appearance" }: Props) {
  const { theme, setTheme } = useTheme();
  const { prefs, setPrefs } = usePrefs();
  const [section, setSection] = useState<Section>(initialSection);
  const [n, setN] = useState(N_DEFAULT);
  const [sam, setSam] = useState("auto");
  const [initials, setInitials] = useState(annotator ?? "");
  const recordingKey = useRef(false);

  useEffect(() => {
    window.settings.get().then((s) => {
      setN(clampN(s.propagateN ?? N_DEFAULT));
      setSam(s.samSize ?? "auto");
    });
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (recordingKey.current) return; // Esc cancels the key being changed (Keyboard section)
      if (e.key === "Escape") (e.preventDefault(), e.stopImmediatePropagation(), onClose());
    };
    window.addEventListener("keydown", k, { capture: true });
    return () => window.removeEventListener("keydown", k, { capture: true });
  }, [onClose]);

  const size = textSizeOf(theme);
  const set = (patch: Partial<typeof prefs>) => setPrefs((p) => ({ ...p, ...patch }));

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal settings" onMouseDown={(e) => e.stopPropagation()}>
        <nav className="set-nav">
          <h2>Settings</h2>
          {SECTIONS.map(([id, label, icon]) => (
            <button key={id} className={`ghost ${section === id ? "selected" : ""}`} onClick={() => setSection(id)}>
              <Icon name={icon} /> {label}
            </button>
          ))}
        </nav>
        <div className="set-body">
          <div className="set-head">
            <h3>{SECTIONS.find(([id]) => id === section)![1]}</h3>
            <button onClick={onClose} title="Close (Esc)"><Icon name="reject" /> Close</button>
          </div>

          {section === "appearance" && (
            <>
              <Row label="Look" hint="Colours of the whole app">
                <div className="set-presets">
                  {PALETTES.map((p) => (
                    <button key={p.id} className={theme.palette === p.id ? "selected" : ""}
                      onClick={() => setTheme((t) => ({ ...t, colors: p.colors, palette: p.id }))}>
                      <span className="lab-dots">
                        {[p.colors.bg, p.colors.panel, p.colors.accent, p.colors.text].map((c, i) => <i key={i} style={{ background: c }} />)}
                      </span>
                      {p.label}
                    </button>
                  ))}
                </div>
              </Row>
              <Row label="Previews on Home" hint="A small frame of each recent project. Hide it when others can see your screen.">
                <Segmented value={prefs.homePreviews ? "on" : "off"} options={[["on", "Shown"], ["off", "Hidden"]]}
                  onChange={(v) => set({ homePreviews: v === "on" })} />
              </Row>
              <Row label="Text size" hint="Also ⌘+ and ⌘− (View menu)">
                <Segmented value={size} options={TEXT_SIZES.map((s) => [s.id, s.label])}
                  onChange={(id) => {
                    const s = TEXT_SIZES.find((x) => x.id === id)!;
                    setTheme((t) => ({ ...t, sizeText: s.text, sizeNum: s.num }));
                  }} />
              </Row>
              <Row label="Frame info row" hint="Frame number, time, active label">
                <Segmented value={theme.frameBar} options={[["top", "Under the tools"], ["bottom", "Under the video bar"]]}
                  onChange={(v) => setTheme((t) => ({ ...t, frameBar: v }))} />
              </Row>
              <Row label="Drawing tools">
                <Segmented value={theme.layoutTools} options={[["top", "Top bar"], ["left", "Left column"]]}
                  onChange={(v) => setTheme((t) => ({ ...t, layoutTools: v }))} />
              </Row>
              <Row label="Labels panel">
                <Segmented value={theme.layoutTags} options={[["left", "Left"], ["right", "Right"]]}
                  onChange={(v) => setTheme((t) => ({ ...t, layoutTags: v }))} />
              </Row>
            </>
          )}

          {section === "labelling" && (
            <>
              <Row label="Frames to propagate (N)" hint="Used by Back and Forward">
                <input type="number" min={1} max={100} value={n} onChange={(e) => setN(Number(e.target.value))}
                  onBlur={() => {
                    const v = clampN(n);
                    setN(v);
                    void window.settings.setPropagateN(v);
                    command(`propagate-n:${v}`);
                  }} />
              </Row>
              <Row label="SAM model">
                <select value={sam} onChange={(e) => {
                  setSam(e.target.value);
                  void window.settings.setSamSize(e.target.value);
                  command(`sam-size:${e.target.value}`);
                }}>
                  {SAM_SIZES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </select>
              </Row>
              <Row label="Detail when a project opens" hint="SAM and Grow outline detail">
                <input type="range" min={DETAIL_MIN} max={DETAIL_MAX} value={prefs.detail} onChange={(e) => set({ detail: Number(e.target.value) })} />
                <span className="num">{prefs.detail}</span>
              </Row>
              <Row label="Tolerance when a project opens" hint="Grow">
                <input type="range" min={TOLERANCE_MIN} max={TOLERANCE_MAX} value={prefs.tolerance} onChange={(e) => set({ tolerance: Number(e.target.value) })} />
                <span className="num">{prefs.tolerance}</span>
              </Row>
              <Row label="Tool reminder" hint="Short tip shown when you choose a tool">
                <Segmented value={String(prefs.tipSeconds)} options={[["0", "Off"], ["3", "3 s"], ["5", "5 s"], ["10", "10 s"]]}
                  onChange={(v) => set({ tipSeconds: Number(v) })} />
              </Row>
            </>
          )}

          {section === "review" && (
            <>
              <Row label="Long interval" hint="Above this many frames, propagating an interval asks for confirmation">
                <input type="number" min={5} max={1000} value={prefs.longInterval}
                  onChange={(e) => set({ longInterval: Math.max(5, Math.min(1000, Number(e.target.value) || DEFAULT_PREFS.longInterval)) })} />
                <span className="muted">frames</span>
              </Row>
              <Row label="Review strip when a project opens">
                <Segmented value={prefs.reviewOpen ? "open" : "closed"} options={[["open", "Open"], ["closed", "Closed"]]}
                  onChange={(v) => set({ reviewOpen: v === "open" })} />
              </Row>
            </>
          )}

          {section === "keyboard" && (
            <>
              <Row label="Label keys 1–9" hint="Right-click a label in the Labels panel, then press 1–9 (0 removes the key)">
                <span className="muted">per label set</span>
              </Row>
              <Row label="All shortcuts" hint="Also ⌘/ or Help in the top bar">
                <button onClick={() => (onClose(), command("shortcuts"))}><Icon name="keyboard" /> Show shortcuts</button>
              </Row>
              <KeyboardKeys recordingRef={recordingKey} />
            </>
          )}

          {section === "profile" && (
            <>
              <Row label="Your initials" hint="Saved with every region you draw">
                <input value={initials} maxLength={4} onChange={(e) => setInitials(e.target.value.toUpperCase())}
                  onBlur={() => initials.trim() && onAnnotator(initials.trim())} style={{ width: 80 }} />
              </Row>
              <Row label="Label lists" hint="Manage them from Home → Labels">
                <span>{masters.length ? masters.map((m) => m.name).join(", ") : "none imported"}</span>
              </Row>
            </>
          )}

          {section === "advanced" && (
            <>
              <Row label="Style lab" hint="Panel to try fonts, colours, icons and layouts piece by piece">
                <Segmented value={prefs.styleLab ? "on" : "off"} options={[["off", "Hidden"], ["on", "Shown"]]}
                  onChange={(v) => set({ styleLab: v === "on" })} />
              </Row>
              <Row label="Welcome" hint="The first-launch window: initials, look, tour">
                <button onClick={() => (set({ welcomeDone: false }), onClose(), command("home"))}>
                  <Icon name="start" /> Show welcome again
                </button>
              </Row>
              <Row label="Tutorial" hint="Guided tour of Home and the editor">
                <button onClick={() => (set({ tutorialPending: true }), onClose(), command("tutorial"))}>
                  <Icon name="tutorial" /> Show tutorial again
                </button>
              </Row>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
