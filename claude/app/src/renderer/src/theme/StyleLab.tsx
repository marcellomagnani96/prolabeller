// Style lab: temporary panel (development only) to choose the new look piece by piece, live on the real app.
// Removed at the end of M4 part 1, when the chosen Theme becomes DEFAULT_THEME.
import { useState } from "react";
import { Icon, type IconName } from "./Icon";
import {
  DEFAULT_THEME, FONTS, ICON_FAMILIES, ICON_VARIANTS, NUM_FONTS, PALETTES, readabilityWarnings,
  type Colors, type Density, type IconFamily, type Theme,
} from "./theme";
import { useTheme } from "./ThemeContext";

const SLOTS_KEY = "prolabeller.styleLab.slots";
type Slot = { name: string; theme: Theme } | null;

const COLOR_FIELDS: [keyof Colors, string][] = [
  ["accent", "Accent"], ["bg", "Background"], ["panel", "Panels"], ["panel2", "Buttons"], ["line", "Borders"],
  ["text", "Text"], ["muted", "Secondary text"], ["stage", "Around the video"],
  ["todo", "Review: to review"], ["danger", "Review: suspicious"], ["ok", "Review: accepted"], ["warn", "Review: corrected"],
];

const PREVIEW: IconName[] = ["select", "polygon", "lasso", "sam", "grow", "undo", "prop-forward", "accept", "reject", "promote", "export", "labels"];

function grouped<T extends { group: string }>(items: T[]): [string, T[]][] {
  const out: [string, T[]][] = [];
  for (const it of items) {
    const g = out.find(([name]) => name === it.group);
    if (g) g[1].push(it);
    else out.push([it.group, [it]]);
  }
  return out;
}

export function StyleLab() {
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [slots, setSlots] = useState<Slot[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(SLOTS_KEY) ?? "null") ?? [null, null, null];
    } catch {
      return [null, null, null];
    }
  });
  const [copied, setCopied] = useState(false);
  const set = (patch: Partial<Theme>) => setTheme((t) => ({ ...t, ...patch }));
  const setColor = (k: keyof Colors, v: string) => setTheme((t) => ({ ...t, colors: { ...t.colors, [k]: v }, palette: "custom" }));
  const saveSlots = (s: Slot[]) => (setSlots(s), localStorage.setItem(SLOTS_KEY, JSON.stringify(s)));
  const variants = ICON_VARIANTS[theme.iconFamily];
  const variant = variants.find((v) => v.id === theme.iconVariant) ?? variants[0];
  const warnings = readabilityWarnings(theme.colors);

  if (!open)
    return (
      <button className="lab-open primary" onClick={() => setOpen(true)} title="Style lab (development only)">
        <Icon name="palette" /> Style lab
      </button>
    );

  return (
    <aside className="lab">
      <div className="lab-head">
        <b>Style lab</b>
        <span className="spacer" />
        <button onClick={() => setOpen(false)}><Icon name="reject" /> Close</button>
      </div>

      <section>
        <h4>Saved combinations</h4>
        {slots.map((s, i) => (
          <div className="lab-row" key={i}>
            <span className="lab-slot">{s ? s.name : `Slot ${i + 1} · empty`}</span>
            <button disabled={!s} onClick={() => s && setTheme(s.theme)}>Load</button>
            <button onClick={() => {
              const name = `${i + 1} · ${FONTS.find((f) => f.id === theme.fontText)?.label.split(" (")[0]} · ${PALETTES.find((p) => p.id === theme.palette)?.label ?? "custom colours"} · ${ICON_FAMILIES.find((f) => f.id === theme.iconFamily)?.label}`;
              saveSlots(slots.map((x, j) => (j === i ? { name, theme } : x)));
            }}>Save here</button>
          </div>
        ))}
      </section>

      <section>
        <h4>Fonts</h4>
        <label>Text
          <select value={theme.fontText} onChange={(e) => set({ fontText: e.target.value })}>
            {grouped(FONTS).map(([g, fs]) => (
              <optgroup key={g} label={g}>{fs.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</optgroup>
            ))}
          </select>
        </label>
        <label>Text size <b className="num">{theme.sizeText}px</b>
          <input type="range" min={11} max={17} step={0.5} value={theme.sizeText} onChange={(e) => set({ sizeText: Number(e.target.value) })} />
        </label>
        <label>Numbers (frames, times, counts)
          <select value={theme.fontNum} onChange={(e) => set({ fontNum: e.target.value })}>
            {grouped(NUM_FONTS).map(([g, fs]) => (
              <optgroup key={g} label={g}>{fs.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</optgroup>
            ))}
          </select>
        </label>
        <label>Number size <b className="num">{theme.sizeNum}px</b>
          <input type="range" min={11} max={20} step={0.5} value={theme.sizeNum} onChange={(e) => set({ sizeNum: Number(e.target.value) })} />
        </label>
        <p className="lab-sample">The quick brown fox · Frame <span className="num">1234 / 3600</span> · t = <span className="num">82.27 s</span></p>
      </section>

      <section>
        <h4>Colours</h4>
        <div className="lab-palettes">
          {PALETTES.map((p) => (
            <button key={p.id} className={theme.palette === p.id ? "selected" : ""} onClick={() => set({ colors: p.colors, palette: p.id })}>
              <span className="lab-dots">
                {[p.colors.bg, p.colors.panel, p.colors.accent, p.colors.text].map((c, i) => <i key={i} style={{ background: c }} />)}
              </span>
              {p.label}
            </button>
          ))}
        </div>
        <div className="lab-colors">
          {COLOR_FIELDS.map(([k, label]) => (
            <label key={k} className="lab-color">
              <input type="color" value={theme.colors[k]} onChange={(e) => setColor(k, e.target.value)} />
              {label}
            </label>
          ))}
        </div>
        {warnings.length ? (
          <div className="lab-warn">
            <Icon name="warning" /> <b>Hard to read:</b>
            <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          </div>
        ) : (
          <p className="hint small"><Icon name="ok" /> All text is readable.</p>
        )}
      </section>

      <section>
        <h4>Icons</h4>
        <label>Family
          <select value={theme.iconFamily} onChange={(e) => {
            const fam = e.target.value as IconFamily;
            const vs = ICON_VARIANTS[fam];
            set({ iconFamily: fam, iconVariant: (vs.find((v) => v.id === "regular") ?? vs[0]).id });
          }}>
            {ICON_FAMILIES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </label>
        {variants.length > 1 && (
          <label>Weight
            <select value={variant.id} onChange={(e) => set({ iconVariant: e.target.value })}>
              {variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </label>
        )}
        {variant.stroke && (
          <label>Line thickness <b className="num">{theme.iconStroke}</b>
            <input type="range" min={1} max={2.75} step={0.25} value={theme.iconStroke} onChange={(e) => set({ iconStroke: Number(e.target.value) })} />
          </label>
        )}
        <label>Icon size <b className="num">{theme.iconSize}px</b>
          <input type="range" min={12} max={22} step={1} value={theme.iconSize} onChange={(e) => set({ iconSize: Number(e.target.value) })} />
        </label>
        <div className="lab-icons">{PREVIEW.map((n) => <Icon key={n} name={n} />)}</div>
      </section>

      <section>
        <h4>Shape</h4>
        <label>Corners <b className="num">{theme.radius}px</b>
          <input type="range" min={0} max={14} step={1} value={theme.radius} onChange={(e) => set({ radius: Number(e.target.value) })} />
        </label>
        <div className="lab-row">
          <span>Spacing</span>
          <div className="segmented">
            {(["compact", "normal", "airy"] as Density[]).map((d) => (
              <button key={d} className={theme.density === d ? "selected" : ""} onClick={() => set({ density: d })}>{d}</button>
            ))}
          </div>
        </div>
      </section>

      <section>
        <h4>Layout</h4>
        <div className="lab-row">
          <span>Drawing tools</span>
          <div className="segmented">
            <button className={theme.layoutTools === "top" ? "selected" : ""} onClick={() => set({ layoutTools: "top" })}>Top bar</button>
            <button className={theme.layoutTools === "left" ? "selected" : ""} onClick={() => set({ layoutTools: "left" })}>Left rail</button>
          </div>
        </div>
        <div className="lab-row">
          <span>Tags panel</span>
          <div className="segmented">
            <button className={theme.layoutTags === "left" ? "selected" : ""} onClick={() => set({ layoutTags: "left" })}>Left</button>
            <button className={theme.layoutTags === "right" ? "selected" : ""} onClick={() => set({ layoutTags: "right" })}>Right</button>
          </div>
        </div>
        <div className="lab-row">
          <span>Frame info row</span>
          <div className="segmented">
            <button className={theme.frameBar === "top" ? "selected" : ""} onClick={() => set({ frameBar: "top" })}>Under tools</button>
            <button className={theme.frameBar === "bottom" ? "selected" : ""} onClick={() => set({ frameBar: "bottom" })}>Under video bar</button>
          </div>
        </div>
        <label className="check">
          <input type="checkbox" checked={theme.vibrancy} onChange={(e) => set({ vibrancy: e.target.checked })} />
          Translucent panels (macOS)
        </label>
      </section>

      <div className="lab-row lab-foot">
        <button onClick={() => setTheme(DEFAULT_THEME)}><Icon name="undo" /> Reset to the default look</button>
        <button onClick={() => {
          void navigator.clipboard.writeText(JSON.stringify(theme, null, 2));
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}><Icon name="clipboard" /> {copied ? "Copied" : "Copy settings"}</button>
      </div>
    </aside>
  );
}
