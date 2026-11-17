// User preferences that are not about the look (the look is in theme/). Stored on this computer.
import { createContext, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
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

/** Commands from the macOS menu (and from buttons that do the same thing), as window events. */
export function onMenu(handler: (id: string) => void): () => void {
  const f = (e: Event) => handler((e as CustomEvent<string>).detail);
  window.addEventListener("app-command", f);
  return () => window.removeEventListener("app-command", f);
}
export const command = (id: string) => window.dispatchEvent(new CustomEvent("app-command", { detail: id }));
