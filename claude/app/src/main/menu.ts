// The macOS menu bar (also the window menu on Windows). Every item sends a command to the page, which runs the
// same code as the matching button. Single-key shortcuts (S, P, Space, Enter…) are shown but not registered here
// (registerAccelerator: false): the page keeps handling the keyboard, so nothing runs twice and typing is unaffected.
// macOS ignores registerAccelerator and still sends a key the page did not take (a letter typed in a text field) to
// the menu: such an item therefore runs only from a click, never from the key (the page already had its turn).
// The keys of the editor's commands can be changed in Settings → Keyboard: the page sends them (setMenuKeys) and the
// menu is rebuilt with them; the accelerators written below are the defaults until then.
import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from "electron";

export interface MenuActions {
  showLogs: () => void;
  showNotices: () => void;
}

let userKeys: Record<string, string> = {}; // command id -> accelerator chosen by the user ("" = no key)
let windowOf: () => BrowserWindow | null = () => null;
let actionsOf: MenuActions = { showLogs: () => {}, showNotices: () => {} };

export function setMenuKeys(accelerators: Record<string, string>): void {
  userKeys = accelerators;
  buildMenu(windowOf, actionsOf);
}

export function buildMenu(win: () => BrowserWindow | null, actions: MenuActions = actionsOf): void {
  windowOf = win;
  actionsOf = actions;
  const send = (id: string) => () => win()?.webContents.send("menu:command", id);
  const item = (label: string, id: string, accelerator?: string, register = false): MenuItemConstructorOptions => {
    const key = !register && id in userKeys ? userKeys[id] || undefined : accelerator; // ⌘ shortcuts are fixed
    const click: MenuItemConstructorOptions["click"] = (_item, _win, event) => {
      if (!register && event.triggeredByAccelerator) return; // e.g. "p" typed in a tag name must not propagate
      send(id)();
    };
    return { label, click, accelerator: key, registerAccelerator: register };
  };
  const isMac = process.platform === "darwin";

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [{
          label: app.name,
          submenu: [
            { role: "about" },
            { label: "Third-Party Licences…", click: () => actions.showNotices() },
            { type: "separator" },
            item("Settings…", "settings", "Cmd+,", true),
            { type: "separator" },
            { role: "services" },
            { type: "separator" },
            { role: "hide" }, { role: "hideOthers" }, { role: "unhide" },
            { type: "separator" },
            { role: "quit" },
          ],
        } as MenuItemConstructorOptions]
      : []),
    {
      label: "File",
      submenu: [
        item("Open Project…", "open-project", "CmdOrCtrl+O", true),
        item("Back to Home", "home", "Shift+CmdOrCtrl+H", true),
        { type: "separator" },
        item("Export for VoTT", "export", "CmdOrCtrl+E", true),
        item("VoTT Token", "token"),
        { type: "separator" },
        ...(isMac ? [{ role: "close" } as MenuItemConstructorOptions] : [item("Settings…", "settings", "Ctrl+,", true), { role: "quit" } as MenuItemConstructorOptions]),
      ],
    },
    {
      label: "Edit",
      submenu: [
        item("Undo", "undo", "CmdOrCtrl+Z"),
        item("Redo", "redo", "Shift+CmdOrCtrl+Z"),
        { type: "separator" },
        { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" },
        { type: "separator" },
        item("Copy Last Labelled Frame", "copy-forward", "C"),
        item("Copy Only the Active Label", "copy-forward-active", "Shift+C"),
        item("Delete Selected Region", "delete", "Backspace"),
      ],
    },
    {
      label: "Tools",
      submenu: [
        item("Select", "tool:select", "S"),
        item("Polygon", "tool:polygon", "D"),
        item("Lasso", "tool:lasso", "L"),
        item("SAM", "tool:sam", "A"),
        item("Grow", "tool:grow", "G"),
      ],
    },
    {
      label: "Video",
      submenu: [
        item("Play / Pause", "play", "Space"),
        { type: "separator" },
        item("Next Frame", "next", "Right"),
        item("Previous Frame", "prev", "Left"),
        item("Next Labelled Frame", "next-labelled", "Shift+Right"),
        item("Previous Labelled Frame", "prev-labelled", "Shift+Left"),
        item("One Second Forward", "second-forward", "PageDown"),
        item("One Second Back", "second-back", "PageUp"),
        item("First Frame", "first", "Home"),
        item("Last Frame", "last", "End"),
        { type: "separator" },
        item("Propagate Forward", "propagate-forward", "P"),
        item("Propagate Back", "propagate-back", "Shift+P"),
        item("Interval Start", "interval-start", "["),
        item("Interval End", "interval-end", "]"),
        item("Propagate Interval", "propagate-interval"),
        { type: "separator" },
        item("Accept Frame", "accept", "Enter"),
        item("Reject Frame", "reject", "Delete"),
        item("Promote & Re-propagate", "promote"),
      ],
    },
    {
      label: "View",
      submenu: [
        item("Show / Hide Labels", "toggle-labels", "H"),
        item("Fit Frame", "fit", "F"),
        item("Search a Label", "search-label", "/"),
        { type: "separator" },
        item("Bigger Text", "text-bigger", "CmdOrCtrl+Plus", true),
        item("Smaller Text", "text-smaller", "CmdOrCtrl+-", true),
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools" } as MenuItemConstructorOptions]),
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        item("Shortcuts", "shortcuts", "CmdOrCtrl+/"),
        item("Change Keys…", "settings-keyboard"),
        item("Tutorial", "tutorial"),
        { type: "separator" },
        { label: "Show Log Files", click: () => actions.showLogs() },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
