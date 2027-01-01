import { useEffect, useRef, useSyncExternalStore } from "react";

export interface Shortcut {
  /** Any of these values of `KeyboardEvent.key`. A letter is given in upper case. */
  readonly keys: readonly string[];
  /** Already translated, for the list of the shortcuts. */
  readonly name: string;
  readonly run: () => void;
}

/** Where the keys have a meaning of their own. */
const OWN_KEYS =
  "input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=menu], [role=tablist], dialog";

let active: readonly (readonly Shortcut[])[] = [];
const listeners = new Set<() => void>();

/** The one place that listens to the keys of the GM screen. */
function handleKey(event: KeyboardEvent): void {
  // A component that used the key has prevented its default.
  if (event.defaultPrevented || event.isComposing) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (document.querySelector("dialog[open]")) return;
  if (event.target instanceof Element && event.target.closest(OWN_KEYS)) return;
  const key = event.key.length === 1 ? event.key.toUpperCase() : event.key;
  const shortcut = active.flat().findLast(({ keys }) => keys.includes(key));
  if (!shortcut) return;
  event.preventDefault();
  shortcut.run();
}

function change(next: typeof active): void {
  if (active.length === 0) window.addEventListener("keydown", handleKey);
  active = next;
  if (active.length === 0) window.removeEventListener("keydown", handleKey);
  for (const listener of listeners) listener();
}

/**
 * Keys that work on the whole screen while the component is shown, except while the user types or a
 * dialog is open. The last component to ask for a key has it.
 */
export function useShortcuts(shortcuts: readonly Shortcut[]): void {
  const latest = useRef(shortcuts);
  useEffect(() => {
    latest.current = shortcuts;
  });
  // Registers again only if what is listed changes, not for each new `run`.
  const listed = JSON.stringify(shortcuts.map(({ keys, name }) => ({ keys, name })));
  useEffect(() => {
    const entries = (JSON.parse(listed) as Omit<Shortcut, "run">[]).map((entry, index) => ({
      ...entry,
      run: () => latest.current[index]?.run(),
    }));
    change([...active, entries]);
    return () => change(active.filter((other) => other !== entries));
  }, [listed]);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** All those that work now, for the help. */
export function useActiveShortcuts(): readonly Shortcut[] {
  return useSyncExternalStore(subscribe, () => active).flat();
}
