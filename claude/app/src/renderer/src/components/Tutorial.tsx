// Guided tour of the editor: one part of the real screen lit at a time, two lines of text, Next / Skip.
// Shown the first time a project opens; again from Help → Tutorial or Settings → Advanced.
import { useEffect, useLayoutEffect, useState } from "react";
import { Icon } from "../theme/Icon";

interface Step {
  target: string | null; // CSS selector of the part to light; null = centred card
  title: string;
  text: string;
}

const STEPS: Step[] = [
  { target: null, title: "Welcome to ProLabeller", text: "A quick tour of the editor: eight short steps. You can reopen it any time from Help → Tutorial." },
  { target: ".project-card", title: "Your project", text: "Project name, your initials and the label set. Export writes the VoTT JSON; the VoTT token opens this project in VoTT." },
  { target: ".clips h3", title: "Clips", text: "The videos of this project. Click one to label it." },
  { target: ".toolbar-center", title: "Drawing tools", text: "Select (S), Polygon (D), Lasso (L), SAM (A) and Grow (G). Choose a label first, then draw." },
  { target: ".tags", title: "Labels", text: "Click a label or press 1–9 to make it active. Right-click a label to give it a key." },
  { target: ".frame-view", title: "The frame", text: "Draw here. Scroll or pinch to zoom, Shift + drag (or two fingers) to move, F to fit." },
  { target: ".videobar", title: "Moving through the video", text: "Space plays and pauses, ← → move one frame, ⇧← ⇧→ jump to the next labelled frame." },
  { target: ".prop-bar", title: "Propagation", text: "Let SAM carry your labels to the next N frames (Forward, Back) or fill an interval between two labelled frames." },
  { target: ".review", title: "Review", text: "Propagated frames appear here: Enter accepts, Delete rejects, red ones are suspicious. Collapse it with the arrow." },
  { target: ".toolbar-right", title: "Help is always here", text: "Help lists every shortcut (⌘/). Settings (⌘,) change size, colours and defaults." },
];

export function Tutorial({ onDone }: { onDone: () => void }) {
  const steps = STEPS.filter((s) => !s.target || document.querySelector(s.target)); // e.g. no review strip yet
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const step = steps[i];

  useLayoutEffect(() => {
    const el = step.target ? document.querySelector(step.target) : null;
    const update = () => setRect(el ? el.getBoundingClientRect() : null);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [step]);

  const next = () => (i + 1 < steps.length ? setI(i + 1) : onDone());
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") onDone();
      else if (e.key === "Enter" || e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft" && i > 0) setI(i - 1);
    };
    window.addEventListener("keydown", k, { capture: true });
    return () => window.removeEventListener("keydown", k, { capture: true });
  });

  const pad = 6;
  const card = { width: 340 };
  let pos: React.CSSProperties = { left: "50%", top: "50%", transform: "translate(-50%, -50%)" };
  if (rect) {
    const below = rect.bottom + 180 < window.innerHeight;
    const left = Math.min(window.innerWidth - card.width - 16, Math.max(16, rect.left + rect.width / 2 - card.width / 2));
    const big = rect.height > window.innerHeight * 0.6; // a tall panel: put the card beside it
    pos = big
      ? { left: rect.left > window.innerWidth / 2 ? rect.left - card.width - 20 : rect.right + 20, top: Math.max(16, rect.top + 40) }
      : below ? { left, top: rect.bottom + pad + 12 } : { left, top: Math.max(16, rect.top - pad - 170) };
  }

  return (
    <div className="tour">
      {rect ? (
        <div className="tour-hole" style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />
      ) : (
        <div className="tour-dim" />
      )}
      <div className="tour-card" style={{ ...pos, width: card.width }}>
        <div className="tour-step num">{i + 1} / {steps.length}</div>
        <h3>{step.title}</h3>
        <p>{step.text}</p>
        <div className="modal-buttons">
          <button onClick={onDone}>Skip</button>
          {i > 0 && <button onClick={() => setI(i - 1)}>Back</button>}
          <button className="primary" onClick={next}>
            {i + 1 < steps.length ? <>Next <Icon name="prop-forward" /></> : <><Icon name="accept" /> Done</>}
          </button>
        </div>
      </div>
    </div>
  );
}
