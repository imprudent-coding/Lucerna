import { useEffect, useState } from "react";

/** Long enough to read the hint about the full screen. */
const FIRST_IDLE_MS = 8000;
const IDLE_MS = 3000;

/** A browser can refuse, and then the screen stays as it is. */
const ignore = () => {};

/** Whether someone is at the computer: the page just opened, or its pointer moved. */
export function usePointerAwake(): boolean {
  const [isAwake, setIsAwake] = useState(true);
  useEffect(() => {
    let timer = setTimeout(() => setIsAwake(false), FIRST_IDLE_MS);
    let place = "";
    const wake = ({ screenX, screenY }: PointerEvent) => {
      // Browsers also send this event when the page changes under a still pointer.
      const isStill = place === `${screenX} ${screenY}`;
      place = `${screenX} ${screenY}`;
      if (isStill) return;
      setIsAwake(true);
      clearTimeout(timer);
      timer = setTimeout(() => setIsAwake(false), IDLE_MS);
    };
    window.addEventListener("pointermove", wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
    };
  }, []);
  return isAwake;
}

/** F or a double click opens and closes the full screen. Returns whether it can be opened now. */
export function useFullScreen(): boolean {
  const [canOpen, setCanOpen] = useState(() => document.fullscreenEnabled);
  useEffect(() => {
    const toggle = () => {
      if (!document.fullscreenEnabled) return;
      if (document.fullscreenElement) document.exitFullscreen().catch(ignore);
      else document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(ignore);
    };
    const press = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "f" || event.repeat) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      toggle();
    };
    const follow = () => setCanOpen(document.fullscreenEnabled && !document.fullscreenElement);
    window.addEventListener("keydown", press);
    window.addEventListener("dblclick", toggle);
    document.addEventListener("fullscreenchange", follow);
    return () => {
      window.removeEventListener("keydown", press);
      window.removeEventListener("dblclick", toggle);
      document.removeEventListener("fullscreenchange", follow);
    };
  }, []);
  return canOpen;
}

/** Keeps the screen on. Browsers allow it only over HTTPS, and take it back from a hidden page. */
export function useWakeLock(): void {
  useEffect(() => {
    // Missing without HTTPS, whatever the types say.
    const wakeLock = navigator.wakeLock as WakeLock | undefined;
    if (!wakeLock) return;
    let isOver = false;
    let isAsking = false;
    let lock: WakeLockSentinel | null = null;
    const ask = async () => {
      if (isAsking || document.visibilityState !== "visible" || (lock && !lock.released)) return;
      isAsking = true;
      lock = await wakeLock.request("screen").catch(() => null);
      isAsking = false;
      if (isOver) void lock?.release().catch(ignore);
    };
    const askAgain = () => void ask();
    askAgain();
    document.addEventListener("visibilitychange", askAgain);
    return () => {
      isOver = true;
      document.removeEventListener("visibilitychange", askAgain);
      void lock?.release().catch(ignore);
    };
  }, []);
}

/** Becomes true when `isOn` has lasted for a while. */
export function useLasting(isOn: boolean, duration: number): boolean {
  const [isLasting, setIsLasting] = useState(false);
  useEffect(() => {
    if (!isOn) return;
    const timer = setTimeout(() => setIsLasting(true), duration);
    return () => {
      clearTimeout(timer);
      setIsLasting(false);
    };
  }, [isOn, duration]);
  return isLasting;
}
