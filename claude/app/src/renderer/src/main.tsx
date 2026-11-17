import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import "./theme/fonts";
import { StyleLab } from "./theme/StyleLab";
import { ThemeProvider } from "./theme/ThemeContext";

if (window.look?.platform === "darwin") document.documentElement.classList.add("mac");
window.look?.onFullscreen((on) => document.documentElement.classList.toggle("fullscreen", on));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <App />
      {import.meta.env.DEV && <StyleLab />}
    </ThemeProvider>
  </StrictMode>,
);
