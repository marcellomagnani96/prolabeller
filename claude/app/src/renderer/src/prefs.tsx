// User preferences that are not about the look (the look is in theme/). Stored on this computer.
import { createContext, useContext, useEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { display, resolveKeys, type CommandKeys } from "./commandKeys";
import { LONG_STRETCH } from "./propagation";
import { DETAIL_DEFAULT, TOLERANCE_DEFAULT } from "./seed";

export interface Prefs {
  detail: number; // SAM/Grow Detail when a project opens
  tolerance: number; // Grow Tolerance when a project opens
  tipSeconds: number; // tool reminder after choosing a tool; 0 = never
  longInterval: number; // frames: above this, an interval asks for confirmation
  reviewOpen: boolean; // review strip open when a project opens
  styleLab: boolean; // show the Style lab button
  tutorialPending: boolean; // start the guided tour at the next editor view
  homePreviews: boolean; // a small frame of each recent project on Home (stored on this computer only)
  welcomeDone: boolean; // the first-launch welcome (initials, look, tour) was completed
  commandKeys: CommandKeys; // keys changed in Settings → Keyboard (only the changes)
}

export const DEFAULT_PREFS: Prefs = {
  detail: DETAIL_DEFAULT,
  tolerance: TOLERANCE_DEFAULT,
  tipSeconds: 5,
  longInterval: LONG_STRETCH,
  reviewOpen: true,
  styleLab: import.meta.env.DEV,
  tutorialPending: true, // first launch
  homePreviews: true,
  welcomeDone: false,
  commandKeys: {},
};

const KEY = "prolabeller.prefs";

function load(): Prefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULT_PREFS;
  }
}

const Ctx = createContext<{ prefs: Prefs; setPrefs: Dispatch<SetStateAction<Prefs>> }>({ prefs: DEFAULT_PREFS, setPrefs: () => {} });

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(load);
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(prefs)), [prefs]);
  return <Ctx.Provider value={{ prefs, setPrefs }}>{children}</Ctx.Provider>;
}

export const usePrefs = () => useContext(Ctx);

/** The current key of every command, and how to show one ("⇧P"; "" when it has none). */
export function useCommandKeys(): { keys: Record<string, string>; keyOf: (id: string) => string } {
  const { prefs } = usePrefs();
  return useMemo(() => {
    const keys = resolveKeys(prefs.commandKeys);
    return { keys, keyOf: (id: string) => display(keys[id] ?? "") };
  }, [prefs.commandKeys]);
}

/** "Label (K)" for a tooltip, or just "Label" when the command has no key. */
export const withKey = (label: string, key: string) => (key ? `${label} (${key})` : label);

/** Commands from the macOS menu (and from buttons that do the same thing), as window events. */
export function onMenu(handler: (id: string) => void): () => void {
  const f = (e: Event) => handler((e as CustomEvent<string>).detail);
  window.addEventListener("app-command", f);
  return () => window.removeEventListener("app-command", f);
}
export const command = (id: string) => window.dispatchEvent(new CustomEvent("app-command", { detail: id }));
