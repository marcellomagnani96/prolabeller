// Guided tour of the editor: one part of the real screen lit at a time, two lines of text, Next / Skip.
// Shown the first time a project opens; again from Help → Tutorial or Settings → Advanced.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../theme/Icon";
import { useCommandKeys } from "../prefs";

interface Step {
  target: string | null; // CSS selector of the part to light; null = centred card
  title: string;
  text: string;
}

export const EDITOR_STEPS: Step[] = [
  { target: null, title: "Welcome to ProLabeller", text: "A quick tour of the editor: eight short steps. You can reopen it any time from Help → Tutorial." },
  { target: ".project-card", title: "Your project", text: "Project name, your initials and the label set. Export writes the VoTT JSON; the VoTT token opens this project in VoTT." },
  { target: ".clips h3", title: "Clips", text: "The videos of this project. Click one to label it." },
  { target: ".toolbar-center", title: "Drawing tools", text: "Select{tool:select}, Polygon{tool:polygon}, Lasso{tool:lasso}, SAM{tool:sam} and Grow{tool:grow}. Choose a label first, then draw." },
  { target: ".tags", title: "Labels", text: "Click a label or press 1–9 to make it active. Right-click a label to give it a key." },
  { target: ".frame-view", title: "The frame", text: "Draw here. Scroll or pinch to zoom, Shift + drag (or two fingers) to move; Fit{fit} shows the whole frame." },
  { target: ".videobar", title: "Moving through the video", text: "Play / pause{play}, one frame back / forward{prev}{next}, previous / next labelled frame{prev-labelled}{next-labelled}. All keys can be changed in Settings → Keyboard." },
  { target: ".prop-bar", title: "Propagation", text: "Let SAM carry your labels to the next N frames (Forward, Back) or fill an interval between two labelled frames." },
  { target: ".review", title: "Review", text: "Propagated frames appear here: Accept{accept}, Reject{reject}; red ones are suspicious. Collapse it with the arrow." },
  { target: ".toolbar-right", title: "Help is always here", text: "Help lists every shortcut (⌘/). Settings (⌘,) change size, colours and defaults." },
];

/** The Home screen: where projects start, and what the status line says. */
export const HOME_STEPS: Step[] = [
  { target: ".home-actions", title: "Start here", text: "New project builds a project from a folder of videos. Open project opens an existing project (its .vott file)." },
  { target: ".home-actions .labels-btn", title: "The label master", text: "The list of structures you can label (acronym, full name, category, colour), one list per surgical approach. Import it once in Labels from an Excel or CSV file (JSON for scripts); a template is there. Its version is a code computed from the file: when the list changes, older projects offer to update." },
  { target: ".home-recent", title: "Recent projects", text: "Your last projects, with a preview and how many frames are labelled. Click one to open it." },
  { target: ".home-foot .sam-status", title: "AI assistance (SAM)", text: "SAM is the AI that draws a structure from a click and carries labels to the next frames (propagation). Green: ready, on the GPU (fast) or CPU (slower). Yellow: SAM is not installed, so the SAM tool and propagation are off; you can still label with Polygon and Lasso (manual) and Grow (semi-automatic)." },
  { target: ".home-foot .version", title: "Version", text: "The version of ProLabeller you are using. Mention it when you report a problem." },
  { target: ".home-head .home-tools", title: "Settings and tutorial", text: "Settings (⌘,) change colours, text size and defaults. Tutorial shows this tour again." },
  { target: null, title: "Next: the editor", text: "Open or create a project: the tour continues inside the editor." },
];

/** "{id}" in a step's text becomes " (key)" with the user's key; "{a}{b}" becomes " (keyA keyB)"; no key, no text. */
export function fillKeys(text: string, keyOf: (id: string) => string): string {
  return text.replace(/(?:\{[\w:-]+\})+/g, (run) => {
    const shown = [...run.matchAll(/\{([\w:-]+)\}/g)].map((m) => keyOf(m[1])).filter(Boolean);
    return shown.length ? ` (${shown.join(" ")})` : "";
  });
}

export function Tutorial({ onDone, steps: all = EDITOR_STEPS }: { onDone: () => void; steps?: Step[] }) {
  const { keyOf } = useCommandKeys();
  const steps = all.filter((s) => !s.target || document.querySelector(s.target)); // e.g. no review strip yet
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(180);
  useLayoutEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight);
  });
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
  const pos = rect ? placeCard(rect, card.width, cardH, pad) : { left: (window.innerWidth - card.width) / 2, top: (window.innerHeight - cardH) / 2 };

  return (
    <div className="tour">
      {rect ? (
        <div className="tour-hole" style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />
      ) : (
        <div className="tour-dim" />
      )}
      <div className="tour-card" ref={cardRef} style={{ ...pos, width: card.width }}>
        <div className="tour-step num">{i + 1} / {steps.length}</div>
        <h3>{step.title}</h3>
        <p>{fillKeys(step.text, keyOf)}</p>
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

/**
 * Where the text card goes: below, above, right or left of the lit part, the first that fits on screen; for a part as
 * big as the screen (the frame), inside it near the top. Always clamped inside the window so Next stays reachable.
 */
export function placeCard(r: { left: number; top: number; right: number; bottom: number; width: number; height: number },
  w: number, h: number, pad: number, view = { width: window.innerWidth, height: window.innerHeight }): { left: number; top: number } {
  const m = 16; // margin from the window edges
  const gap = pad + 12;
  const centreX = r.left + r.width / 2 - w / 2;
  const centreY = r.top + r.height / 2 - h / 2;
  const options = [
    { left: centreX, top: r.bottom + gap, fits: r.bottom + gap + h <= view.height - m },
    { left: centreX, top: r.top - gap - h, fits: r.top - gap - h >= m },
    { left: r.right + gap, top: centreY, fits: r.right + gap + w <= view.width - m },
    { left: r.left - gap - w, top: centreY, fits: r.left - gap - w >= m },
  ];
  const pick = options.find((o) => o.fits) ?? { left: centreX, top: r.top + 40 }; // inside, near the top
  return {
    left: Math.min(view.width - w - m, Math.max(m, pick.left)),
    top: Math.min(view.height - h - m, Math.max(m, pick.top)),
  };
}
