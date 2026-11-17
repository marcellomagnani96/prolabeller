// Settings → Keyboard: the key of every command. Click a key, press the new one; Esc cancels.
// A key already used by another command moves here, and that command is left without a key (said in the note).
import { useEffect, useState, type MutableRefObject } from "react";
import { comboOf, display, KEY_COMMANDS, refusal, setCommandKey } from "../commandKeys";
import { useCommandKeys, usePrefs } from "../prefs";
import { Icon } from "../theme/Icon";

const LABEL = new Map(KEY_COMMANDS.map((c) => [c.id, c.label]));
const GROUPS = [...new Set(KEY_COMMANDS.map((c) => c.group))];
const MODIFIERS = new Set(["Shift", "Alt", "Meta", "Control", "CapsLock", "Fn"]);

/** `recordingRef` tells Settings that Esc belongs to the key being recorded, not to closing the window. */
export function KeyboardKeys({ recordingRef }: { recordingRef: MutableRefObject<boolean> }) {
  const { prefs, setPrefs } = usePrefs();
  const { keys } = useCommandKeys();
  const [recording, setRecording] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; warn: boolean } | null>(null);

  const assign = (id: string, combo: string) => {
    const r = setCommandKey(prefs.commandKeys, id, combo);
    setPrefs((p) => ({ ...p, commandKeys: r.custom }));
    const what = combo ? `${LABEL.get(id)}: ${display(combo)}` : `${LABEL.get(id)}: no key`;
    setNote(r.moved ? { text: `${what}. ${LABEL.get(r.moved)} had this key and now has none.`, warn: true } : { text: what, warn: false });
    setRecording(null);
  };

  useEffect(() => {
    recordingRef.current = recording !== null;
    return () => void (recordingRef.current = false);
  }, [recording, recordingRef]);

  useEffect(() => {
    if (!recording) return;
    const k = (e: KeyboardEvent) => {
      if (MODIFIERS.has(e.key)) return; // wait for the key that goes with ⇧
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return (setRecording(null), setNote(null));
      const combo = comboOf(e);
      if (!combo) return setNote({ text: "⌘ and Ctrl combinations stay with the menu. Press another key, or Esc to cancel.", warn: true });
      const why = refusal(recording, combo);
      if (why) return setNote({ text: `${why} Press another key, or Esc to cancel.`, warn: true });
      assign(recording, combo);
    };
    window.addEventListener("keydown", k, { capture: true });
    return () => window.removeEventListener("keydown", k, { capture: true });
  }); // re-registered every render: always sees the current keys

  const changed = Object.keys(prefs.commandKeys).length > 0;

  return (
    <div className="key-settings">
      <p className="hint">
        Click a key, then press the new one (Esc cancels). A key can have ⇧; ⌘ combinations stay with the menu, 1–9 with the labels.
      </p>
      {note && <p className={`key-note ${note.warn ? "warn" : ""}`}>{note.text}</p>}
      {GROUPS.map((g) => (
        <section key={g}>
          <h4>{g}</h4>
          {KEY_COMMANDS.filter((c) => c.group === g).map((c) => {
            const on = recording === c.id;
            const custom = c.id in prefs.commandKeys;
            return (
              <div key={c.id} className={`key-row ${on ? "recording" : ""}`}>
                <span>{c.label}</span>
                {on ? (
                  <span className="set-control">
                    <span className="key-wait">Press a key…</span>
                    {custom && (
                      <button className="small" onClick={() => assign(c.id, c.key)}>
                        <Icon name="undo" /> Default{c.key ? ` (${display(c.key)})` : ""}
                      </button>
                    )}
                    {keys[c.id] && <button className="small" onClick={() => assign(c.id, "")}><Icon name="reject" /> No key</button>}
                    <button className="small ghost" onClick={() => (setRecording(null), setNote(null))}><Icon name="cancel" /> Cancel</button>
                  </span>
                ) : (
                  <button className={`small key-btn ${custom ? "custom" : ""}`} onClick={() => (setRecording(c.id), setNote(null))}
                    title={custom ? `Changed (default: ${display(c.key) || "no key"}). Click to change` : "Click to change"}>
                    <Icon name="keyboard" /> {keys[c.id] ? <kbd>{display(keys[c.id])}</kbd> : <span className="muted">no key</span>}
                  </button>
                )}
              </div>
            );
          })}
        </section>
      ))}
      <div className="set-control key-reset">
        <button disabled={!changed} onClick={() => (setPrefs((p) => ({ ...p, commandKeys: {} })), setRecording(null),
          setNote({ text: "All keys are back to their defaults.", warn: false }))}>
          <Icon name="reload" /> Restore all default keys
        </button>
      </div>
    </div>
  );
}
