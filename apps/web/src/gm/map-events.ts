import { useEffect, useRef } from "react";
import type {
  MapDragEvent,
  MapPointer,
  MapPointerEvent,
  MapViewOptions,
} from "../rendering/map-view.ts";
import { useGm } from "./gm-context.ts";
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
  /**
   * Who takes the `start` of a drag receives the rest, until one `end` or one `cancelled`, which comes
   * also if it is no longer shown. Without it the main button drags tokens and the map.
   */
  readonly onDrag?: (event: MapDragEvent) => boolean | void;
  /** For everyone: where the pointer is with nothing pressed, or null outside the map. */
  readonly onPointerMove?: (pointer: MapPointer | null) => void;
  /** For everyone. */
  readonly onCameraChange?: NonNullable<MapViewOptions["onCameraChange"]>;
}

type Entry = Layered & { readonly get: () => MapEventHandlers };

const entries = new Set<Entry>();
/** Who has the drag in progress. */
let dragOwner: Entry | null = null;

/** Follows the events of the map while the component is shown. */
export function useMapEvents(handlers: MapEventHandlers): void {
  const layer = useLayer();
  const { view } = useGm();
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    const entry = { layer, get: () => latest.current };
    entries.add(entry);
    return () => {
      entries.delete(entry);
      if (dragOwner === entry) view?.cancelDrag();
    };
  }, [layer, view]);
}

/** The cursor over the map while the active tool is shown, as in CSS. It can change at any time. */
export function useMapCursor(cursor: string | null): void {
  const { view } = useGm();
  useEffect(() => {
    view?.setCursor(cursor);
    return () => view?.setCursor(null);
  }, [view, cursor]);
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

/** Returns false if nobody took the start of the drag. */
export function takeMapDrag(event: MapDragEvent): boolean {
  if (event.phase !== "start") {
    const owner = dragOwner;
    if (event.phase !== "move") dragOwner = null;
    owner?.get().onDrag?.(event);
    return true;
  }
  return byStrength([...entries]).some((entry) => {
    const { onDrag } = entry.get();
    if (!onDrag) return false;
    // Before the answer, because the tool can cancel the drag at once.
    dragOwner = entry;
    if (onDrag(event) !== false) return true;
    dragOwner = null;
    return false;
  });
}

export const reportPointer: NonNullable<MapViewOptions["onPointerMove"]> = (pointer) => {
  for (const { get } of entries) get().onPointerMove?.(pointer);
};

export const reportCamera: NonNullable<MapViewOptions["onCameraChange"]> = (camera) => {
  for (const { get } of entries) get().onCameraChange?.(camera);
};
