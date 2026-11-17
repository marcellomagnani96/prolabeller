// First launch: initials, look and text size (applied live behind the window), then the offer of a guided tour.
// Shown again from Settings → Advanced.
import { useState } from "react";
import logoMark from "../assets/logo-mark.png";
import { Icon } from "../theme/Icon";
import { PALETTES, TEXT_SIZES, textSizeOf } from "../theme/theme";
import { useTheme } from "../theme/ThemeContext";

interface Props {
  initials: string | null;
  onDone: (initials: string, tour: boolean) => void;
}

export function Welcome({ initials: start, onDone }: Props) {
  const { theme, setTheme } = useTheme();
  const [step, setStep] = useState(0);
  const [initials, setInitials] = useState(start ?? "");
  const ok = /^[A-Za-z]{2,4}$/.test(initials.trim());
  const done = (tour: boolean) => onDone(initials.trim().toUpperCase(), tour);

  return (
    <div className="modal-backdrop welcome-backdrop">
      <div className="modal welcome">
        <div className="welcome-steps">
          {["You", "Look", "Tour"].map((label, i) => (
            <span key={label} className={i === step ? "on" : i < step ? "past" : ""}>{label}</span>
          ))}
        </div>

        {step === 0 && (
          <>
            <img className="welcome-logo" src={logoMark} alt="" />
            <h2>Welcome to ProLabeller</h2>
            <p className="muted">Labelling software for AI training data. Three quick choices and you are ready.</p>
            <label>
              Your initials
              <input autoFocus value={initials} maxLength={4} placeholder="e.g. MM" onChange={(e) => setInitials(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && ok && setStep(1)} />
              <span className="hint small">Saved with every region you draw, so the team knows who labelled what.</span>
            </label>
            <div className="modal-buttons">
              <button className="primary" disabled={!ok} onClick={() => setStep(1)}>Next <Icon name="prop-forward" /></button>
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <h2>Choose the look</h2>
            <p className="muted">The app behind this window changes as you choose. You can change it later in Settings (⌘,).</p>
            <div className="welcome-looks">
              {PALETTES.map((p) => (
                <button key={p.id} className={`welcome-look ${theme.palette === p.id ? "selected" : ""}`}
                  onClick={() => setTheme((t) => ({ ...t, colors: p.colors, palette: p.id }))}>
                  <span className="welcome-swatch" style={{ background: p.colors.bg, borderColor: p.colors.line }}>
                    <i style={{ background: p.colors.panel }} />
                    <i style={{ background: p.colors.accent }} />
                    <i style={{ background: p.colors.text }} />
                  </span>
                  {p.label}
                </button>
              ))}
            </div>
            <div className="welcome-size">
              <span>Text size</span>
              <div className="segmented">
                {TEXT_SIZES.map((s) => (
                  <button key={s.id} className={textSizeOf(theme) === s.id ? "selected" : ""}
                    onClick={() => setTheme((t) => ({ ...t, sizeText: s.text, sizeNum: s.num }))}>{s.label}</button>
                ))}
              </div>
              <span className="welcome-sample">Frame <span className="num">125 / 3329</span></span>
            </div>
            <div className="modal-buttons">
              <button onClick={() => setStep(0)}>Back</button>
              <button className="primary" onClick={() => setStep(2)}>Next <Icon name="prop-forward" /></button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h2>Take the tour?</h2>
            <p className="muted">
              A short guided tour: first this Home screen (new and open project, the SAM indicator, the version), then
              the editor when you open a project. You can start it again any time from Help → Tutorial.
            </p>
            <div className="modal-buttons">
              <button onClick={() => setStep(1)}>Back</button>
              <button onClick={() => done(false)}>Not now</button>
              <button className="primary" onClick={() => done(true)}><Icon name="tutorial" /> Start the tour</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
