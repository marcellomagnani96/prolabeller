import { createContext, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { applyTheme, barHeight, DEFAULT_THEME, type Theme } from "./theme";

const KEY = "prolabeller.styleLab.current";

function load(): Theme {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return saved ? { ...DEFAULT_THEME, ...saved, colors: { ...DEFAULT_THEME.colors, ...saved.colors } } : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

const Ctx = createContext<{ theme: Theme; setTheme: Dispatch<SetStateAction<Theme>> }>({ theme: DEFAULT_THEME, setTheme: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(load);
  useEffect(() => {
    applyTheme(theme);
    localStorage.setItem(KEY, JSON.stringify(theme));
    window.look?.setVibrancy(theme.vibrancy);
    window.look?.setTitleBarHeight(barHeight(theme));
  }, [theme]);
  return <Ctx.Provider value={{ theme, setTheme }}>{children}</Ctx.Provider>;
}

export const useTheme = () => useContext(Ctx);
