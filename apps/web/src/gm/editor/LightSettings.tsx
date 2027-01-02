import { MAX_LIGHT_RADIUS, type Language } from "@lucerna/schema";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/buttons.tsx";
import { NumberField } from "../../components/fields.tsx";
import { formatDistance } from "../../i18n/format.ts";
import { useGm } from "../gm-context.ts";
import { useEditor } from "./editor-context.ts";
import { isSameLook, LIGHT_COLOR_NAMES, LIGHT_COLORS, LIGHT_PRESET_NAMES, LIGHT_PRESETS, type LightLook } from "./lights.ts"; // prettier-ignore

const STEP = 0.5;

interface Settings {
  /** Those selected, or the next one. */
  readonly looks: readonly LightLook[];
  readonly onChange: (change: Partial<LightLook>) => void;
  /** What is being typed or chosen, or null when it is given up. */
  readonly onPreview: (change: Partial<LightLook> | null) => void;
}

/** What the lights have in common. */
function common<Key extends keyof LightLook>(looks: readonly LightLook[], key: Key) {
  const [first] = looks;
  return first && looks.every((look) => look[key] === first[key]) ? first[key] : null;
}

export function LightSettings({ looks, onChange, onPreview }: Settings) {
  const { t } = useTranslation();
  const { focusMap } = useEditor();
  const color = common(looks, "color")?.toLowerCase();
  /** So that the next key, as that of the undo, is for the map. */
  const choose = (change: Partial<LightLook>) => {
    onChange(change);
    focusMap();
  };
  return (
    <>
      <div className="editor-pairs" role="group" aria-label={t("gm.editor.lights.presets")}>
        {LIGHT_PRESET_NAMES.map((name) => (
          <Button
            key={name}
            aria-pressed={looks.every((look) => isSameLook(look, LIGHT_PRESETS[name]))}
            aria-keyshortcuts="T"
            onClick={() => choose(LIGHT_PRESETS[name])}
          >
            <Dot color={LIGHT_PRESETS[name].color} />
            {t(`gm.editor.lights.preset.${name}`)}
          </Button>
        ))}
      </div>
      <div className="editor-pairs">
        {(["bright", "dim"] as const).map((key) => (
          <Radius
            key={key}
            label={t(`gm.editor.lights.${key}`)}
            value={common(looks, key)}
            onChange={(value) => onChange({ [key]: value })}
            onPreview={(value) => onPreview(value === null ? null : { [key]: value })}
          />
        ))}
      </div>
      <p className="gm-panel-help">{t("gm.editor.lights.levels")}</p>
      <div className="editor-colors" role="group" aria-label={t("gm.editor.lights.color")}>
        {LIGHT_COLOR_NAMES.map((name) => (
          <Button
            key={name}
            aria-label={t(`gm.editor.lights.colors.${name}`)}
            title={t(`gm.editor.lights.colors.${name}`)}
            aria-pressed={color === LIGHT_COLORS[name]}
            onClick={() => choose({ color: LIGHT_COLORS[name] })}
          >
            <Dot color={LIGHT_COLORS[name]} />
          </Button>
        ))}
        <AnyColor
          value={color ?? LIGHT_COLORS.white}
          onChange={(value) => choose({ color: value })}
          onPreview={(value) => onPreview(value === null ? null : { color: value })}
        />
      </div>
    </>
  );
}

const Dot = ({ color }: { color: string }) => (
  <span className="editor-dot" style={{ backgroundColor: color }} aria-hidden="true" />
);

/** One step for what was typed, and not one for each digit. */
function Radius({
  label,
  value,
  onChange,
  onPreview,
}: {
  label: string;
  value: number | null;
  onChange: (value: number) => void;
  onPreview: (value: number | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const { distanceUnit } = useGm().state.campaign;
  const { focusMap } = useEditor();
  const [draft, setDraft] = useState<{ readonly value: number | null } | null>(null);
  const shown = draft ? draft.value : value;
  const isValid = shown !== null && shown >= 0 && shown <= MAX_LIGHT_RADIUS;
  const finish = () => {
    if (!draft) return;
    setDraft(null);
    onPreview(null);
    if (isValid && shown !== value) onChange(shown);
  };
  return (
    <div
      onKeyDown={(event) => {
        // Leaving the field saves it.
        if (event.key === "Enter" && isValid) focusMap();
        if (event.key !== "Escape") return;
        setDraft(null);
        onPreview(null);
      }}
    >
      <NumberField
        label={label}
        value={shown}
        min={0}
        max={MAX_LIGHT_RADIUS}
        step={STEP}
        hint={shown !== null && isValid ? formatDistance(shown, i18n.language as Language, distanceUnit) : undefined} // prettier-ignore
        error={
          draft && !isValid ? t("gm.editor.lights.badRadius", { max: MAX_LIGHT_RADIUS }) : undefined
        }
        onChange={(next) => {
          setDraft({ value: next });
          onPreview(next !== null && next >= 0 && next <= MAX_LIGHT_RADIUS ? next : null);
        }}
        onBlur={finish}
      />
    </div>
  );
}

/** The browser says each color that is tried with `input`, and the one chosen with `change`. */
function AnyColor({
  value,
  onChange,
  onPreview,
}: {
  value: string;
  onChange: (value: string) => void;
  onPreview: (value: string | null) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const choose = useRef(onChange);
  useEffect(() => {
    choose.current = (next) => {
      setDraft(null);
      onPreview(null);
      if (next !== value) onChange(next);
    };
  });
  useEffect(() => {
    const element = input.current;
    const listen = () => element && choose.current(element.value);
    element?.addEventListener("change", listen);
    return () => element?.removeEventListener("change", listen);
  }, []);
  return (
    <label className="editor-any-color">
      <input
        ref={input}
        type="color"
        value={draft ?? value}
        // React calls it for both events.
        onChange={(event) => {
          if (event.nativeEvent.type !== "input") return;
          setDraft(event.target.value);
          onPreview(event.target.value);
        }}
        onBlur={() => {
          setDraft(null);
          onPreview(null);
        }}
      />
      {t("gm.editor.lights.anyColor")}
    </label>
  );
}

/** Why a light can be there and change nothing. */
export function LightNote({ isDay, isHidden }: { isDay: boolean; isHidden: boolean }) {
  const { t } = useTranslation();
  if (isHidden) return <p className="editor-note">{t("gm.editor.lights.hidden")}</p>;
  return isDay && <p className="editor-note">{t("gm.editor.lights.byDay")}</p>;
}
