import { pointSegmentDistance, segment, type Point } from "@lucerna/engine";
import type { Opening, Scene } from "@lucerna/schema";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createPortal } from "react-dom";
import { Menu } from "../components/menu.tsx";
import { nameOfOpening } from "./editor/describe.ts";
import { highlightOf, leafEndOf } from "./editor/elements.ts";
import { centerOf, changeOpenings, toggleDoors, withType } from "./editor/openings.ts";
import { useGm } from "./gm-context.ts";
import { LayerContext } from "./layers.ts";
import { useMapCursor, useMapEvents } from "./map-events.ts";
import { MapOverlay } from "./MapOverlay.tsx";
import { isInside, isOnToken } from "./selection.ts";
import { useShortcuts } from "./shortcuts.ts";

/** How near a door is hit, in pixels of the page. */
const REACH = { mouse: 12, pen: 14, touch: 22 };
/** In squares: seen from near, a door is as thick as in the image. */
const THICKNESS = 0.15;

/** The door that a click at a point is for. The leaf of an open one counts too. */
export function findDoor(
  { openings, grid }: Pick<Scene, "openings" | "grid">,
  [x, y]: Point,
  { scale, pointerType }: { scale: number; pointerType: keyof typeof REACH },
): Opening | null {
  const reach = Math.max(REACH[pointerType] / scale, THICKNESS * grid.size);
  let best: { door: Opening; away: number } | null = null;
  for (const door of openings) {
    if (door.type === "window") continue;
    const lines = [segment(door.from, door.to)];
    if (door.state === "open") lines.push(segment(door.from, leafEndOf(door)));
    const away = Math.min(...lines.map((line) => pointSegmentDistance(x, y, line)));
    if (away <= reach && (!best || away < best.away)) best = { door, away };
  }
  return best?.door ?? null;
}

/** As one reads: by rows of squares, then from left to right. */
export function sortDoors({ openings, grid }: Pick<Scene, "openings" | "grid">): Opening[] {
  const rowOf = (door: Opening) => Math.floor((centerOf(door)[1] - grid.offsetY) / grid.size);
  return openings
    .filter(({ type }) => type !== "window")
    .sort((a, b) => rowOf(a) - rowOf(b) || centerOf(a)[0] - centerOf(b)[0]);
}

const typeOfPointer = (source: MouseEvent): keyof typeof REACH => {
  const type = "pointerType" in source ? source.pointerType : "mouse";
  return type === "touch" || type === "pen" ? type : "mouse";
};

/** As long as the double click of most systems, and as far as a hand moves meanwhile, in pixels of the page. */
const PAIR = { milliseconds: 500, mouse: 6, pen: 6, touch: 20 };

/** During play: a click opens or closes a door, or offers to reveal a secret one. */
export function Doors({ scene, focusMap }: { scene: Scene; focusMap: () => void }) {
  const { t } = useTranslation();
  const { editing, view, tokens, selected } = useGm();
  const [hoveredId, setHovered] = useState<string | null>(null);
  /** The one chosen with the keyboard, until the GM selects something else. */
  const [chosen, setChosen] = useState<{ id: string; selection: string } | null>(null);
  const [menu, setMenu] = useState<{ id: string; at: Point } | null>(null);
  const selection = selected.map(({ id }) => id).join();
  const doors = useMemo(() => sortDoors(scene), [scene]);
  const doorOf = (id: string | undefined | null) => doors.find((door) => door.id === id);
  const focused = chosen?.selection === selection ? doorOf(chosen.id) : undefined;

  /** The click that last used a door: the players must not see it open for a moment after a double click. */
  const lastUse = useRef<MouseEvent | null>(null);
  const isSecondClick = (source: MouseEvent) => {
    const last = lastUse.current;
    lastUse.current = null;
    return (
      last !== null &&
      source.timeStamp - last.timeStamp < PAIR.milliseconds &&
      Math.hypot(source.clientX - last.clientX, source.clientY - last.clientY) <=
        PAIR[typeOfPointer(source)]
    );
  };
  const scale = () => view?.camera.scale ?? 1;
  const operate = (door: Opening, at: Point) => {
    if (door.type === "secret_door") setMenu({ id: door.id, at });
    else editing.commit(scene, toggleDoors(scene, new Set([door.id])));
  };
  useMapEvents({
    onClick: ({ tokenId, position, source }) => {
      setChosen(null);
      // A token over a door wins, and Shift is for the selection.
      if (tokenId !== null || !position || source.shiftKey) return false;
      const door = findDoor(scene, position, { scale: scale(), pointerType: typeOfPointer(source) }); // prettier-ignore
      if (!door) return false;
      // The menu of a secret door is closed by the second press, and opens again.
      if (door.type === "door") {
        if (isSecondClick(source)) return true;
        lastUse.current = source;
      }
      operate(door, [source.clientX, source.clientY]);
      return true;
    },
    onPointerMove: (pointer) => {
      const isFree = pointer && !isOnToken(pointer.position, tokens, scene.grid.size);
      const door = isFree && findDoor(scene, pointer.position, { scale: scale(), pointerType: pointer.pointerType }); // prettier-ignore
      setHovered(door ? door.id : null);
    },
  });
  const hovered = doorOf(hoveredId);

  const go = (by: 1 | -1) => {
    const last = doors.findIndex(({ id }) => id === focused?.id);
    const index = last < 0 ? (by > 0 ? 0 : doors.length - 1) : (last + by + doors.length) % doors.length; // prettier-ignore
    const door = doors[index];
    if (!door) return;
    setChosen({ id: door.id, selection });
    // The next Enter is for the door, and not for the button just used.
    focusMap();
    const center = centerOf(door);
    if (view && !isInside(center, view.visibleRect)) view.centerOn(center, { animate: true });
  };
  useShortcuts([
    { keys: ["O"], name: t("gm.openings.next"), run: (event) => go(event.shiftKey ? -1 : 1) },
  ]);
  const shapes = useMemo(() => {
    const shown = focused ?? hovered;
    return shown ? highlightOf(shown, "play") : [];
  }, [focused, hovered]);
  const secret = doorOf(menu?.id);
  const describe = (door: Opening) =>
    t("gm.openings.focused", {
      number: doors.indexOf(door) + 1,
      total: doors.length,
      name: nameOfOpening(t, door),
      action: t(`gm.openings.enter.${door.type === "secret_door" ? "secret" : door.type === "door" && door.state === "open" ? "open" : "closed"}`), // prettier-ignore
    });

  return (
    <>
      {shapes.length > 0 && <MapOverlay shapes={shapes} />}
      {hovered && <DoorCursor />}
      <p className="gm-selected gm-door" role="status">
        {focused && describe(focused)}
      </p>
      {focused && (
        <LayerContext value="tool">
          <DoorKeys
            name={t("gm.openings.use")}
            onUse={() => operate(focused, view?.toClient(centerOf(focused)) ?? [0, 0])}
            onLeave={() => setChosen(null)}
          />
        </LayerContext>
      )}
      {menu &&
        secret?.type === "secret_door" &&
        createPortal(
          <Menu
            key={menu.id}
            label={t("gm.openings.type.secret_door")}
            at={menu.at}
            onClose={() => setMenu(null)}
            items={[
              {
                label: t("gm.openings.reveal"),
                onSelect: () =>
                  editing.commit(
                    scene,
                    changeOpenings(scene, new Set([secret.id]), withType("door")),
                  ),
              },
            ]}
          />,
          document.body,
        )}
    </>
  );
}

function DoorCursor() {
  useMapCursor("pointer");
  return null;
}

/** Only while a door is chosen: otherwise these keys are for the tokens. */
function DoorKeys({
  name,
  onUse,
  onLeave,
}: {
  name: string;
  onUse: () => void;
  onLeave: () => void;
}) {
  // prettier-ignore
  const { t } = useTranslation();
  useShortcuts([
    { keys: ["Enter"], name, run: onUse },
    { keys: ["Escape"], name: t("gm.keys.escape"), run: onLeave },
  ]);
  return null;
}
