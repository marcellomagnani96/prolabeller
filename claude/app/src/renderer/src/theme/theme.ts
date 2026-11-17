// The one place where the app's look is decided. Every choice becomes a CSS variable on <html>; components and
// styles.css only read the variables. During M4 the Style lab panel edits a Theme live; afterwards the chosen
// Theme becomes DEFAULT_THEME and the panel goes away.

export type IconFamily = "lucide" | "phosphor" | "tabler" | "heroicons" | "material";
export type Density = "compact" | "normal" | "airy";

export interface Colors {
  bg: string; // app background, behind everything
  panel: string; // side panels, toolbars
  panel2: string; // raised controls (buttons, selected rows)
  line: string; // borders
  text: string;
  muted: string; // secondary text
  accent: string;
  stage: string; // around the video frame
  ok: string;
  danger: string;
  warn: string;
  todo: string; // review strip: to review
}

export interface Theme {
  fontText: string; // a FONTS id
  fontNum: string; // a NUM_FONTS id
  sizeText: number; // px
  sizeNum: number; // px
  colors: Colors;
  palette: string; // PALETTES id the colours started from ("custom" once edited)
  iconFamily: IconFamily;
  iconVariant: string; // a variant of the family (see ICON_VARIANTS)
  iconStroke: number; // stroke width for line families
  iconSize: number; // px
  radius: number; // px
  density: Density;
  vibrancy: boolean; // macOS translucent side panels
  layoutTools: "top" | "left";
  layoutTags: "right" | "left";
  frameBar: "top" | "bottom"; // frame info row: under the tools, or under the video bar
}

const SYSTEM = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif';
const SYSTEM_MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

export interface FontChoice { id: string; label: string; group: string; stack: string }

export const FONTS: FontChoice[] = [
  { id: "system", label: "System (SF Pro on Mac)", group: "System", stack: SYSTEM },
  ...[
    ["Inter", "Neutral"], ["Geist", "Neutral"], ["IBM Plex Sans", "Neutral"], ["Source Sans 3", "Neutral"],
    ["Public Sans", "Neutral"], ["DM Sans", "Neutral"], ["Figtree", "Neutral"], ["Instrument Sans", "Neutral"],
    ["Manrope", "Character"], ["Space Grotesk", "Character"], ["Sora", "Character"], ["Outfit", "Character"],
    ["Plus Jakarta Sans", "Character"], ["Lexend", "Character"], ["Work Sans", "Character"],
  ].map(([name, group]) => ({ id: name, label: name, group, stack: `"${name} Variable", ${SYSTEM}` })),
];

export const NUM_FONTS: FontChoice[] = [
  { id: "same", label: "Same as text", group: "Proportional", stack: "var(--font-text)" },
  { id: "system", label: "System (SF Pro on Mac)", group: "Proportional", stack: SYSTEM },
  { id: "system-mono", label: "System mono (SF Mono on Mac)", group: "Monospaced", stack: SYSTEM_MONO },
  { id: "JetBrains Mono", label: "JetBrains Mono", group: "Monospaced", stack: `"JetBrains Mono Variable", ${SYSTEM_MONO}` },
  { id: "Geist Mono", label: "Geist Mono", group: "Monospaced", stack: `"Geist Mono Variable", ${SYSTEM_MONO}` },
  { id: "IBM Plex Mono", label: "IBM Plex Mono", group: "Monospaced", stack: `"IBM Plex Mono", ${SYSTEM_MONO}` },
];

export const ICON_FAMILIES: { id: IconFamily; label: string }[] = [
  { id: "lucide", label: "Lucide" },
  { id: "phosphor", label: "Phosphor" },
  { id: "tabler", label: "Tabler" },
  { id: "heroicons", label: "Heroicons" },
  { id: "material", label: "Material Symbols" },
];

/** Variants per family; `stroke` = drawn with lines, so the stroke slider applies. */
export const ICON_VARIANTS: Record<IconFamily, { id: string; label: string; stroke: boolean }[]> = {
  lucide: [{ id: "regular", label: "Line", stroke: true }],
  tabler: [{ id: "regular", label: "Line", stroke: true }],
  heroicons: [{ id: "regular", label: "Outline", stroke: true }, { id: "fill", label: "Solid", stroke: false }],
  phosphor: ["thin", "light", "regular", "bold", "fill", "duotone"].map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1), stroke: false })),
  material: [{ id: "light", label: "Light", stroke: false }, { id: "regular", label: "Regular", stroke: false }, { id: "fill", label: "Filled", stroke: false }],
};

const STATUS = { ok: "#3fb950", danger: "#f85149", warn: "#e3b341", todo: "#6b7079" };

export const PALETTES: { id: string; label: string; colors: Colors }[] = [
  // From the logo (silver PL on black), chosen by the user on 2026-11-17.
  { id: "silver", label: "Silver", colors: { bg: "#0a0a0b", panel: "#121214", panel2: "#1c1c1f", line: "#2a2a2e", text: "#ececee", muted: "#8e8e95", accent: "#e8e8ea", stage: "#000000", ...STATUS } },
  { id: "graphite", label: "Graphite", colors: { bg: "#1e1f22", panel: "#2b2d31", panel2: "#33363c", line: "#3f434a", text: "#e6e7ea", muted: "#9a9ea6", accent: "#3d8bfd", stage: "#111214", ...STATUS } },
  { id: "apple", label: "Apple dark", colors: { bg: "#1c1c1e", panel: "#262628", panel2: "#3a3a3c", line: "#3d3d40", text: "#f2f2f7", muted: "#98989f", accent: "#0a84ff", stage: "#0e0e10", ok: "#30d158", danger: "#ff453a", warn: "#ffd60a", todo: "#636366" } },
  { id: "midnight", label: "Midnight violet", colors: { bg: "#0f1115", panel: "#161920", panel2: "#1f232c", line: "#2a2f3a", text: "#e8eaf0", muted: "#8b93a3", accent: "#7c6cff", stage: "#08090c", ...STATUS } },
  { id: "teal", label: "Slate teal", colors: { bg: "#121619", panel: "#1a2024", panel2: "#232b30", line: "#2f393f", text: "#e6edf0", muted: "#8fa0a8", accent: "#2dd4bf", stage: "#0a0d0f", ...STATUS } },
  { id: "amber", label: "Ink amber", colors: { bg: "#141312", panel: "#1d1b19", panel2: "#292522", line: "#38332d", text: "#eeeae4", muted: "#a39b90", accent: "#f5a524", stage: "#0b0a09", ...STATUS } },
  { id: "oled", label: "Black sky", colors: { bg: "#000000", panel: "#0e0e10", panel2: "#1a1a1d", line: "#26262b", text: "#fafafa", muted: "#8a8a93", accent: "#38bdf8", stage: "#000000", ...STATUS } },
];

export const DEFAULT_THEME: Theme = {
  fontText: "system",
  fontNum: "same",
  sizeText: 13,
  sizeNum: 13,
  colors: PALETTES.find((p) => p.id === "silver")!.colors, // matches the logo (user, 2026-11-17)
  palette: "silver",
  iconFamily: "lucide",
  iconVariant: "regular",
  iconStroke: 1.75,
  iconSize: 15,
  radius: 6,
  density: "normal",
  vibrancy: false,
  layoutTools: "top",
  layoutTags: "right",
  frameBar: "top",
};

const DENSITY: Record<Density, { padY: number; padX: number; gap: number; bar: number; side: number }> = {
  compact: { padY: 3, padX: 8, gap: 6, bar: 38, side: 200 },
  normal: { padY: 5, padX: 11, gap: 8, bar: 44, side: 220 },
  airy: { padY: 8, padX: 14, gap: 11, bar: 52, side: 244 },
};

export const barHeight = (t: Theme): number => DENSITY[t.density].bar;

/** WCAG contrast ratio of two #rrggbb colours (1 = same, 21 = black on white). */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Black or white, whichever reads better on `bg`. */
export function onColor(bg: string): string {
  return contrast(bg, "#ffffff") >= contrast(bg, "#111111") ? "#ffffff" : "#111111";
}

/** Pairs that must stay readable, with the minimum ratio (4.5 body text, 3 secondary/large text). */
export function readabilityWarnings(c: Colors): string[] {
  const checks: [string, string, string, number][] = [
    ["Text on background", c.text, c.bg, 4.5],
    ["Text on panels", c.text, c.panel, 4.5],
    ["Text on buttons", c.text, c.panel2, 4.5],
    ["Secondary text on panels", c.muted, c.panel, 3],
    ["Secondary text on buttons", c.muted, c.panel2, 3],
    ["Label on accent buttons", onColor(c.accent), c.accent, 4.5],
    ["Borders on panels", c.line, c.panel, 1.15],
  ];
  return checks.filter(([, a, b, min]) => contrast(a, b) < min).map(([what, a, b, min]) => `${what}: ${contrast(a, b).toFixed(1)} (needs ${min})`);
}

export function applyTheme(t: Theme): void {
  const r = document.documentElement.style;
  const c = t.colors;
  const d = DENSITY[t.density];
  const alpha = (hex: string, a: number) => (t.vibrancy ? `color-mix(in srgb, ${hex} ${a}%, transparent)` : hex);
  const vars: Record<string, string> = {
    "--font-text": (FONTS.find((f) => f.id === t.fontText) ?? FONTS[0]).stack,
    "--font-num": (NUM_FONTS.find((f) => f.id === t.fontNum) ?? NUM_FONTS[0]).stack,
    "--fs-text": `${t.sizeText}px`,
    "--fs-num": `${t.sizeNum}px`,
    "--bg": alpha(c.bg, 70),
    "--panel": alpha(c.panel, 62),
    "--panel-2": c.panel2,
    "--line": c.line,
    "--text": c.text,
    "--muted": c.muted,
    "--accent": c.accent,
    "--on-accent": onColor(c.accent),
    // A light metallic shading on accent buttons, like the logo's.
    "--accent-fill": `linear-gradient(180deg, color-mix(in srgb, ${c.accent} 88%, white), color-mix(in srgb, ${c.accent} 80%, black))`,
    "--stage": c.stage,
    "--ok": c.ok,
    "--danger": c.danger,
    "--warn": c.warn,
    "--s-todo": c.todo,
    "--s-sus": c.danger,
    "--s-acc": c.ok,
    "--s-cor": c.warn,
    "--s-key": c.accent,
    "--icon-size": `${t.iconSize}px`,
    "--icon-stroke": String(t.iconStroke),
    "--radius": `${t.radius}px`,
    "--radius-lg": `${Math.round(t.radius * 1.6)}px`,
    "--pad-y": `${d.padY}px`,
    "--pad-x": `${d.padX}px`,
    "--gap": `${d.gap}px`,
    "--bar-h": `${d.bar}px`,
    "--side-w": `${d.side}px`,
  };
  for (const [k, v] of Object.entries(vars)) r.setProperty(k, v);
  document.documentElement.classList.toggle("vibrant", t.vibrancy);
}

/** Text sizes offered in Settings (and ⌘+ / ⌘−): px for text and for numbers. */
export const TEXT_SIZES: { id: "S" | "M" | "L"; label: string; text: number; num: number }[] = [
  { id: "S", label: "Small", text: 12, num: 12 },
  { id: "M", label: "Medium", text: 13, num: 13 },
  { id: "L", label: "Large", text: 15, num: 15.5 },
];

/** The size id closest to the theme's text size. */
export function textSizeOf(t: Theme): "S" | "M" | "L" {
  return TEXT_SIZES.reduce((best, s) => (Math.abs(s.text - t.sizeText) < Math.abs(best.text - t.sizeText) ? s : best)).id;
}

/** One step bigger (+1) or smaller (−1), as ⌘+ / ⌘− do. */
export function stepTextSize(t: Theme, dir: 1 | -1): Theme {
  const i = TEXT_SIZES.findIndex((s) => s.id === textSizeOf(t));
  const s = TEXT_SIZES[Math.max(0, Math.min(TEXT_SIZES.length - 1, i + dir))];
  return { ...t, sizeText: s.text, sizeNum: s.num };
}
