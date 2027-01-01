import { useEffect, useRef } from "react";
import type { MapPointerEvent, MapViewOptions } from "../rendering/map-view.ts";
import { byStrength, useLayer, type Layered } from "./layers.ts";

type PointerHandler = (event: MapPointerEvent) => boolean | void;

/**
 * Each event goes to the active tool, then to the panel, then to the page, which selects and opens
 * the menu of a token. Who has a function for it stops it, unless the function returns false.
 */
export interface MapEventHandlers {
  readonly onClick?: PointerHandler;
  readonly onDoubleClick?: PointerHandler;
  readonly onContextMenu?: PointerHandler;
  /** For everyone. */
  readonly onCameraChange?: NonNullable<MapViewOptions["onCameraChange"]>;
}

const entries = new Set<Layered & { readonly get: () => MapEventHandlers }>();

/** Follows the events of the map while the component is shown. */
export function useMapEvents(handlers: MapEventHandlers): void {
  const layer = useLayer();
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    const entry = { layer, get: () => latest.current };
    entries.add(entry);
    return () => void entries.delete(entry);
  }, [layer]);
}

/** Returns false if nobody took the event. */
export function takeMapEvent(
  name: "onClick" | "onDoubleClick" | "onContextMenu",
  event: MapPointerEvent,
): boolean {
  return byStrength([...entries]).some(({ get }) => {
    const handler = get()[name];
    return handler !== undefined && handler(event) !== false;
  });
}

export const reportCamera: NonNullable<MapViewOptions["onCameraChange"]> = (camera) => {
  for (const { get } of entries) get().onCameraChange?.(camera);
};
