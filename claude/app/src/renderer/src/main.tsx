import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import "./theme/fonts";
import { StyleLab } from "./theme/StyleLab";
import { command, PrefsProvider, usePrefs } from "./prefs";
import { ThemeProvider } from "./theme/ThemeContext";

if (window.look?.platform === "darwin") document.documentElement.classList.add("mac");
window.look?.onMenu((id) => command(id));
window.look?.onFullscreen((on) => document.documentElement.classList.toggle("fullscreen", on));

function LabWhenEnabled() {
  const { prefs } = usePrefs();
  return prefs.styleLab ? <StyleLab /> : null;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <PrefsProvider>
        <App />
        <LabWhenEnabled />
      </PrefsProvider>
    </ThemeProvider>
  </StrictMode>,
);
