import type { Point } from "@lucerna/engine";
import type { Scene } from "@lucerna/schema";
import { clampToImage } from "@lucerna/table";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MapDragEvent } from "../../rendering/map-view.ts";
import { useGm } from "../gm-context.ts";
import { useMapEvents } from "../map-events.ts";
import { isInside } from "../selection.ts";
import { useShortcuts } from "../shortcuts.ts";
import { useEditor } from "./editor-context.ts";

/** Parts of a square for an arrow with Shift. With snapping, a smaller step would not be seen. */
const FINE = { snapping: 4, free: 20 };

export interface Pointer {
  /** As it is, before snapping. */
  readonly position: Point;
  /** `key` is the cursor moved with the arrows. */
  readonly type: "mouse" | "touch" | "pen" | "key";
}

/** With the keys that are held now. */
export interface Aimed extends Pointer {
  readonly isSnapping: boolean;
  /** Shift keeps the line to 45 degrees. With the arrows it has another use. */
  readonly isStraight: boolean;
  /** Pixels of the page for each pixel of the image. */
  readonly scale: number;
}

interface Handlers {
  /** A click, a tap, or Enter at the cursor of the keyboard. */
  readonly onPress: (pointer: Aimed, hasShift: boolean) => void;
  /** Enter with no cursor. */
  readonly onEnter?: () => void;
  readonly enterName: string;
  readonly onDoubleClick?: (pointer: Aimed) => void;
  readonly onDrag: (pointer: Aimed, event: MapDragEvent) => void;
  /** The cursor of the keyboard has moved, and is to be described. */
  readonly onCursor: (pointer: Aimed) => void;
}

/**
 * The mouse, the fingers and the keyboard as one pointer on the map. Every tool of the editor takes
 * all the events: none reaches the tokens.
 */
export function usePointer(scene: Scene, handlers: Handlers) {
  const { t } = useTranslation();
  const { view } = useGm();
  const editor = useEditor();
  const [pointer, setPointer] = useState<Pointer | null>(
    editor.cursor && { position: editor.cursor, type: "key" },
  );
  const [scale, setScale] = useState(view?.camera.scale ?? 1);
  const [held, setHeld] = useState({ shift: false, alt: false });

  // The browser tells the map about the keys only when the pointer moves.
  useEffect(() => {
    const hold = (event: KeyboardEvent) => {
      // Alone it would open the menu of the browser.
      if (event.key === "Alt") event.preventDefault();
      setHeld((last) =>
        last.shift === event.shiftKey && last.alt === event.altKey
          ? last
          : { shift: event.shiftKey, alt: event.altKey },
      );
    };
    const release = () => setHeld({ shift: false, alt: false });
    window.addEventListener("keydown", hold);
    window.addEventListener("keyup", hold);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", hold);
      window.removeEventListener("keyup", hold);
      window.removeEventListener("blur", release);
    };
  }, []);

  const aimed = (next: Pointer, { shift, alt } = held): Aimed => ({
    ...next,
    isSnapping: editor.isSnapping !== alt,
    isStraight: shift && next.type !== "key",
    scale,
  });
  const keysOf = (event: { shiftKey: boolean; altKey: boolean }) => ({
    shift: event.shiftKey,
    alt: event.altKey,
  });

  useMapEvents({
    onPointerMove: (moved) => {
      if (moved) {
        setPointer({ position: moved.position, type: moved.pointerType });
        editor.setCursor(null);
      } else setPointer((last) => (last?.type === "key" ? last : null));
    },
    onClick: ({ position, source }) => {
      if (!position) return;
      const isTouch = "pointerType" in source && source.pointerType === "touch";
      const pressed: Pointer = { position, type: isTouch ? "touch" : "mouse" };
      setPointer(isTouch ? null : pressed);
      handlers.onPress(aimed(pressed, keysOf(source)), source.shiftKey);
    },
    onDoubleClick: ({ position, source }) => {
      if (position) handlers.onDoubleClick?.(aimed({ position, type: "mouse" }, keysOf(source)));
    },
    onContextMenu: () => undefined,
    onDrag: (event) => {
      const { position, pointerType: type, phase } = event;
      const dragged: Pointer = { position, type };
      const isOver = phase === "end" || phase === "cancelled";
      setPointer(isOver && type === "touch" ? null : dragged);
      handlers.onDrag(aimed(dragged, keysOf(event)), event);
    },
    onCameraChange: (camera) => setScale(camera.scale),
  });

  const moveTo = (position: Point) => {
    const next: Pointer = { position: clampToImage([...position], scene.image), type: "key" };
    editor.setCursor(next.position);
    setPointer(next);
    if (view && !isInside(next.position, view.visibleRect)) view.centerOn(next.position);
    return aimed(next, { shift: false, alt: held.alt });
  };
  const { size, offsetX, offsetY } = scene.grid;
  const start = (): Point => {
    if (pointer) return pointer.position;
    const last = editor.cursor;
    const seen = view?.visibleRect ?? { x: 0, y: 0, ...scene.image };
    if (last && isInside(last, seen)) return last;
    return [seen.x + seen.width / 2, seen.y + seen.height / 2];
  };
  const go = (columns: number, rows: number) => (event: KeyboardEvent) => {
    const [x, y] = start();
    const fine = size / (editor.isSnapping ? FINE.snapping : FINE.free);
    /** The next line of the grid on that side. Across, the nearest one. */
    const next = (value: number, offset: number, by: number) => {
      const place = (value - offset) / size;
      const nearest = Math.round(place);
      const from = by === 0 || Math.abs(place - nearest) < 1e-6 ? nearest : by > 0 ? Math.floor(place) : Math.ceil(place); // prettier-ignore
      return offset + (from + by) * size;
    };
    const to: Point = event.shiftKey
      ? [x + columns * fine, y + rows * fine]
      : // A cursor moved finely keeps its place on the other axis.
        [columns === 0 ? x : next(x, offsetX, columns), rows === 0 ? y : next(y, offsetY, rows)];
    const isFirst = pointer?.type !== "key";
    handlers.onCursor(
      moveTo(isFirst && !event.shiftKey ? [next(x, offsetX, columns), next(y, offsetY, rows)] : to),
    );
  };
  useShortcuts([
    { keys: ["ArrowLeft"], name: t("gm.keys.left"), run: go(-1, 0) },
    { keys: ["ArrowRight"], name: t("gm.keys.right"), run: go(1, 0) },
    { keys: ["ArrowUp"], name: t("gm.keys.up"), run: go(0, -1) },
    { keys: ["ArrowDown"], name: t("gm.keys.down"), run: go(0, 1) },
    {
      keys: ["Enter"],
      name: handlers.enterName,
      run: (event) => {
        if (pointer?.type === "key") handlers.onPress(aimed(pointer), event.shiftKey);
        else handlers.onEnter?.();
      },
    },
  ]);

  return { pointer: pointer && aimed(pointer), scale, moveTo };
}
