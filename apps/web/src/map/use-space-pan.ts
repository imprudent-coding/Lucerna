import { useEffect } from "react";
import type { MapView } from "../rendering/map-view.ts";

/** They use the space bar too. */
const PRESSED = "button, a[href], summary, [role=button]";

/** A focused button over the map always has its key. */
function isForMap(target: EventTarget | null, isPointing: boolean): boolean {
  if (!(target instanceof Element) || document.querySelector("dialog[open]")) return false;
  const isInMap = target.closest(".scene-map") !== null;
  if (target.closest(PRESSED)) return isPointing && !isInMap;
  return isInMap || target === document.body;
}

/** While the space bar is held, the main button moves the map, whatever the active tool. */
export function useSpacePan(view: MapView | null, isOn: boolean): void {
  useEffect(() => {
    if (!view || !isOn) return;
    let isHeld = false;
    // After a click on the button of a tool the focus stays there, but the pointer went on the map.
    let isPointing = false;
    const point = () => {
      isPointing = true;
    };
    const leave = () => {
      isPointing = false;
    };
    const release = () => {
      if (isHeld) view.holdPan(false, "space");
      isHeld = false;
    };
    const press = (event: KeyboardEvent) => {
      if (event.key !== " " || event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (!isHeld && !isForMap(event.target, isPointing)) return;
      event.preventDefault();
      if (!isHeld) view.holdPan(true, "space");
      isHeld = true;
    };
    const lift = (event: KeyboardEvent) => {
      if (event.key !== " " || !isHeld) return;
      // Some browsers press a button when the key goes up.
      event.preventDefault();
      release();
    };
    view.canvas.addEventListener("pointermove", point);
    view.canvas.addEventListener("pointerleave", leave);
    window.addEventListener("focusin", leave);
    window.addEventListener("keydown", press);
    window.addEventListener("keyup", lift);
    window.addEventListener("blur", release);
    return () => {
      release();
      view.canvas.removeEventListener("pointermove", point);
      view.canvas.removeEventListener("pointerleave", leave);
      window.removeEventListener("focusin", leave);
      window.removeEventListener("keydown", press);
      window.removeEventListener("keyup", lift);
      window.removeEventListener("blur", release);
    };
  }, [view, isOn]);
}
