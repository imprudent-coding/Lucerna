import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../components/buttons.tsx";
import { MarkerIcon } from "../../../markers/MarkerIcon.tsx";

const COLORS = {
  red: "#ff7a6b",
  orange: "#f2a24a",
  yellow: "#f5dc5a",
  green: "#86d46c",
  teal: "#5fd0c8",
  blue: "#74acff",
  purple: "#c08dff",
  white: "#f4ecdf",
} as const;
type Color = keyof typeof COLORS;
const isColor = (key: string): key is Color => key in COLORS;

/** A marker that the rules do not have. */
export function CustomMarker({
  name: given,
  onCreate,
  onCancel,
}: {
  name: string;
  onCreate: (marker: { name: string; color: string }) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(given);
  const [color, setColor] = useState<Color>("purple");
  const isReady = name.trim() !== "";
  return (
    <form
      className="marker-custom"
      aria-label={t("gm.combat.markers.custom")}
      onSubmit={(event) => {
        event.preventDefault();
        if (isReady) onCreate({ name: name.trim(), color: COLORS[color] });
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onCancel();
      }}
    >
      <input
        aria-label={t("gm.combat.markers.name")}
        placeholder={t("gm.combat.markers.name")}
        autoComplete="off"
        autoFocus
        maxLength={60}
        value={name}
        onChange={({ target }) => setName(target.value)}
      />
      <div role="group" aria-label={t("gm.combat.markers.color")}>
        {Object.keys(COLORS)
          .filter(isColor)
          .map((key) => (
            <button
              key={key}
              type="button"
              aria-label={t(`gm.combat.markers.colors.${key}`)}
              title={t(`gm.combat.markers.colors.${key}`)}
              aria-pressed={key === color}
              onClick={() => setColor(key)}
            >
              <MarkerIcon mark={{ type: "custom", name, color: COLORS[key] }} />
            </button>
          ))}
      </div>
      <div className="marker-custom-buttons">
        <Button type="submit" kind="primary" isBlocked={!isReady}>
          {t("gm.combat.markers.create")}
        </Button>
        <Button onClick={onCancel}>{t("common.cancel")}</Button>
      </div>
    </form>
  );
}
