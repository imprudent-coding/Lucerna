import { useEffect, useRef, useSyncExternalStore } from "react";
import { byStrength, useLayer, type Layered } from "./layers.ts";

export interface Shortcut {
  /**
   * Any of these values of `KeyboardEvent.key`. A letter is given in upper case. With the control key,
   * or the command key of a Mac, it is `Ctrl+Z` or `Ctrl+Shift+Z`. Shift alone does not count.
   */
  readonly keys: readonly string[];
  /** Already translated, for the list of the shortcuts. */
  readonly name: string;
  /** With `false` the key goes on to what the browser does with it. */
  readonly run: (event: KeyboardEvent) => unknown;
}

/** Where the keys have a meaning of their own. */
const OWN_KEYS =
  "input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=menu], dialog";
/** What the tabs use. The others work there too, as the focus stays on a tab after a click. */
const TAB_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]);

/** They already use these keys. */
const PRESSED_KEYS = new Set(["Enter", " "]);
const PRESSED = "button, a[href], summary, [role=button]";

/** Where "select all" is for what is written there. */
const TEXT_FIELDS =
  "input:not([type=checkbox], [type=radio], [type=color]), textarea, [contenteditable]:not([contenteditable=false])";

interface Entry extends Layered {
  readonly shortcuts: readonly Shortcut[];
}

let active: readonly Entry[] = [];

const find = (key: string): Shortcut | undefined =>
  byStrength(active)
    .flatMap(({ shortcuts }) => shortcuts)
    .find(({ keys }) => keys.includes(key));

const listeners = new Set<() => void>();

/** The one place that listens to the keys of the GM screen. */
function handleKey(event: KeyboardEvent): void {
  // A component that used the key has prevented its default.
  if (event.defaultPrevented || event.isComposing) return;
  if (event.altKey) return;
  if (document.querySelector("dialog[open]")) return;
  const name = event.key.length === 1 ? event.key.toUpperCase() : event.key;
  const hasControl = event.ctrlKey || event.metaKey;
  const key = hasControl ? `Ctrl+${event.shiftKey ? "Shift+" : ""}${name}` : name;
  // The browser would select the text of the page, and then move it instead of drawing.
  if (key === "Ctrl+A" && !(event.target instanceof Element && event.target.closest(TEXT_FIELDS))) {
    event.preventDefault();
  }
  if (event.target instanceof Element && event.target.closest(OWN_KEYS)) return;
  if (PRESSED_KEYS.has(key) && event.target instanceof Element && event.target.closest(PRESSED)) {
    return;
  }
  if (TAB_KEYS.has(key) && event.target instanceof Element && event.target.closest("[role=tablist]")) return; // prettier-ignore
  const shortcut = find(key);
  if (!shortcut) return;
  if (shortcut.run(event) !== false) event.preventDefault();
}

function change(next: typeof active): void {
  if (active.length === 0) window.addEventListener("keydown", handleKey);
  active = next;
  if (active.length === 0) window.removeEventListener("keydown", handleKey);
  for (const listener of listeners) listener();
}

/**
 * Keys that work on the whole screen while the component is shown, except while the user types or a
 * dialog is open. If several parts ask for the same key, the active tool has it, then the panel, then
 * the page. Two components of the same part must not ask for the same one.
 */
export function useShortcuts(shortcuts: readonly Shortcut[]): void {
  const layer = useLayer();
  const latest = useRef(shortcuts);
  useEffect(() => {
    latest.current = shortcuts;
  });
  // Registers again only if what is listed changes, not for each new `run`.
  const listed = JSON.stringify(shortcuts.map(({ keys, name }) => ({ keys, name })));
  useEffect(() => {
    const own = (JSON.parse(listed) as Omit<Shortcut, "run">[]).map((entry, index) => ({
      ...entry,
      run: (event: KeyboardEvent) => latest.current[index]?.run(event),
    }));
    const entry = { layer, shortcuts: own };
    change([...active, entry]);
    return () => change(active.filter((other) => other !== entry));
  }, [layer, listed]);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** All those that work now, or only those of the active tool, for the help. */
export function useActiveShortcuts(only?: "tool"): readonly Shortcut[] {
  return useSyncExternalStore(subscribe, () => active)
    .filter(({ layer }) => !only || layer === only)
    .flatMap(({ shortcuts }) => shortcuts)
    .filter((shortcut) => find(shortcut.keys[0] ?? "") === shortcut);
}
