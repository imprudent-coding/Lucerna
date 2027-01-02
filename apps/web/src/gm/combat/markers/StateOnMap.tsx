import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, IconButton } from "../../../components/buttons.tsx";
import { CloseIcon } from "../../../components/icons.tsx";
import { COMBAT_PARTS } from "../../extensions.ts";
import { useGm } from "../../gm-context.ts";
import { useShortcuts } from "../../shortcuts.ts";
import { useCombat } from "../combat-context.ts";
import "./markers.css";

const HEALTH_KEY = "Z";
const MARKERS_KEY = "X";
type Field = "health" | "markers";

const findField = (field: Field) => document.querySelector<HTMLElement>(`[data-asked=${field}]`);

/** Hit points and markers of the selected creatures over the map, when the combat panel is not there. */
export function StateOnMap() {
  const { t } = useTranslation();
  const { creatures, canSelect } = useGm();
  const { hasPanel } = useCombat();
  const [isOpen, setIsOpen] = useState(false);
  /** The field that waits for the box to open. */
  const asked = useRef<Field | null>(null);
  const opener = useRef<Element | null>(null);
  const hasSelection = canSelect && creatures.selectedIds.length > 0;
  const isShown = isOpen && !hasPanel && hasSelection;

  const open = (field: Field) => {
    const input = findField(field);
    if (input) return input.focus();
    asked.current = field;
    opener.current = document.activeElement;
    setIsOpen(true);
  };
  const close = () => {
    setIsOpen(false);
    if (opener.current instanceof HTMLElement) opener.current.focus();
  };
  useEffect(() => {
    if (!isShown || asked.current === null) return;
    findField(asked.current)?.focus();
    asked.current = null;
  }, [isShown]);

  useShortcuts(
    hasSelection
      ? [
          { keys: [HEALTH_KEY], name: t("gm.combat.health.key"), run: () => open("health") },
          { keys: [MARKERS_KEY], name: t("gm.combat.markers.key"), run: () => open("markers") },
        ]
      : [],
  );

  if (hasPanel || !hasSelection) return null;
  if (!isShown) {
    return (
      <Button
        className="state-on-map-open"
        aria-keyshortcuts={MARKERS_KEY}
        onClick={() => open("markers")}
      >
        {t("gm.combat.markers.open")} <kbd aria-hidden="true">{MARKERS_KEY}</kbd>
      </Button>
    );
  }
  return (
    <section
      className="state-on-map"
      aria-label={t("gm.combat.markers.open")}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        close();
      }}
    >
      <IconButton
        className="state-on-map-close"
        label={t("common.close")}
        icon={<CloseIcon />}
        tooltipSide="bottom-left"
        onClick={close}
      />
      {COMBAT_PARTS.map(({ id, Selected }) => Selected && <Selected key={id} />)}
    </section>
  );
}
