import type { Scene } from "@lucerna/schema";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../../components/buttons.tsx";
import { Icon } from "../../../../components/icons.tsx";
import type { MapShape } from "../../../../rendering/map-view.ts";
import { useGm } from "../../../gm-context.ts";
import { useMapCursor } from "../../../map-events.ts";
import { MapOverlay } from "../../../MapOverlay.tsx";
import { useShortcuts } from "../../../shortcuts.ts";
import { describeOpening, describePoint } from "../../describe.ts";
import { useEditor } from "../../editor-context.ts";
import { highlightOf, refusalSign, snapSign } from "../../elements.ts";
import { newId } from "../../new-id.ts";
import { newOpening, OPENING_TYPES, putOpening, type OpeningType } from "../../openings.ts";
import { OpeningTypeButtons } from "../../OpeningTypeButtons.tsx";
import type { EditorTool } from "../../tools.ts";
import { usePointer, type Aimed } from "../../use-pointer.ts";

/** How near the wall has to be, in pixels of the page. */
const REACH = { mouse: 24, pen: 24, touch: 36, key: 24 };
/** In squares. */
const WIDTHS = [0.5, 1, 2] as const;
const PREVIEW = "preview";

function Openings({ scene }: { scene: Scene }) {
  const { t } = useTranslation();
  const { editing } = useGm();
  const { say, focusMap } = useEditor();
  const [type, setType] = useState<OpeningType>("door");
  const [squares, setSquares] = useState<number>(1);
  /** Where one was just put: there the next one does not fit, and that is no news. */
  const [last, setLast] = useState<Aimed["position"] | null>(null);

  const putAt = (pointer: Aimed, id: string) =>
    putOpening(scene, [pointer.position[0], pointer.position[1]], {
      opening: newOpening(id, type),
      width: squares * scene.grid.size,
      reach: REACH[pointer.type] / scale,
      scale,
      isSnapping: pointer.isSnapping,
    });
  const press = (pressed: Aimed) => {
    const result = putAt(pressed, newId());
    if (!result.ok) return say(t(`gm.editor.openings.${result.reason}`));
    if (editing.commit(scene, result.scene) !== "sent") return;
    setLast(pressed.position);
    const added = result.scene.openings.at(-1);
    if (added) say(`${t("gm.editor.openings.done")} ${describeOpening(t, added, scene)}`);
  };
  const { pointer, scale } = usePointer(scene, {
    onPress: press,
    enterName: t("gm.editor.openings.enter"),
    // The preview follows a drag too, as with a finger there is no other.
    onDrag: (dragged, { phase }) => {
      if (phase === "end") press(dragged);
    },
    onCursor: (cursor) => {
      const result = putAt(cursor, PREVIEW);
      const added = result.ok && result.scene.openings.at(-1);
      const place = describePoint(t, cursor.position, scene);
      if (added) say(describeOpening(t, added, scene));
      else say(`${place}. ${result.ok ? "" : t(`gm.editor.openings.${result.reason}`)}`);
    },
  });
  useMapCursor("crosshair");

  const next = <Value,>(values: readonly Value[], value: Value) =>
    values[(values.indexOf(value) + 1) % values.length] ?? value;
  const sizeName = (count: number) => t("gm.editor.squares", { count });
  const chooseType = (chosen: OpeningType) => {
    setType(chosen);
    say(t(`gm.openings.type.${chosen}`));
  };
  const chooseWidth = (chosen: number) => {
    setSquares(chosen);
    say(sizeName(chosen));
  };
  useShortcuts([
    {
      keys: ["T"],
      name: t("gm.editor.openings.nextType"),
      run: () => chooseType(next<OpeningType>(OPENING_TYPES, type)),
    },
    {
      keys: ["B"],
      name: t("gm.editor.openings.nextWidth"),
      run: () => chooseWidth(next<number>(WIDTHS, squares)),
    },
  ]);

  const result = pointer && putAt(pointer, PREVIEW);
  const isStill = pointer?.position[0] === last?.[0] && pointer?.position[1] === last?.[1];
  const added = result?.ok ? result.scene.openings.at(-1) : undefined;
  const shapes: MapShape[] = added ? highlightOf(added, "editor") : [];
  if (pointer && result && !result.ok && !isStill) {
    shapes.push(
      ...(result.reason === "no_wall"
        ? snapSign([pointer.position[0], pointer.position[1]], null, scale)
        : refusalSign([pointer.position[0], pointer.position[1]], t(`gm.editor.openings.${result.reason}`), scale)), // prettier-ignore
    );
  }
  if (pointer?.type === "key") {
    shapes.push(...snapSign([pointer.position[0], pointer.position[1]], "grid", scale));
  }

  /** So that the next Enter is for the map. */
  const then = (run: () => void) => () => {
    run();
    focusMap();
  };
  return (
    <>
      <MapOverlay shapes={shapes} layer="above" />
      <p>{t("gm.editor.openings.help")}</p>
      <OpeningTypeButtons value={type} onChoose={(chosen) => then(() => chooseType(chosen))()} />
      <div className="editor-types" role="group" aria-label={t("gm.editor.openings.width")}>
        {WIDTHS.map((width) => (
          <Button
            key={width}
            aria-pressed={width === squares}
            aria-keyshortcuts="B"
            onClick={then(() => chooseWidth(width))}
          >
            {sizeName(width)}
          </Button>
        ))}
      </div>
    </>
  );
}

export default {
  id: "openings",
  order: 40,
  name: (t) => t("gm.editor.openings.name"),
  key: "4",
  icon: (
    <Icon>
      <path d="M3 20h4M17 20h4M7 20V4h10v16zM14 12v1" />
    </Icon>
  ),
  Active: Openings,
} satisfies EditorTool;
