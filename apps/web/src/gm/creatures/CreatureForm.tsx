import {
  MAX_ARMOR_CLASS,
  MAX_DISTANCE,
  MAX_HIT_POINTS,
  MAX_NAME_LENGTH,
  type DistanceUnit,
} from "@lucerna/schema";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Result } from "../../backend/backend.ts";
import { Button } from "../../components/buttons.tsx";
import { NumberField, TextField } from "../../components/fields.tsx";
import { Form, useForm, type FormState } from "../../components/form.tsx";
import { distancePerSquare } from "../../i18n/format.ts";
import { useGm } from "../gm-context.ts";
import { FileButton } from "../scenes/FileButton.tsx";
import { sceneNameFrom } from "../scenes/image-file.ts";
import { resize, sizeOf, USUAL_SIZE, type Owner } from "./model.ts";
import { SizeSelect } from "./SizeSelect.tsx";
import { Thumbnail } from "./Thumbnail.tsx";
import { UploadList } from "./UploadList.tsx";
import { useCreatureCommands } from "./use-creature-commands.ts";
import type { NewKind } from "./use-creatures.ts";
import { useUploads } from "./use-uploads.ts";

/** Distances are in squares. */
interface Values {
  name: string;
  size: number;
  maxHitPoints: number;
  armorClass: number;
  speed: number;
  darkvision: number;
}

/** Those of an ordinary person, to be able to start with a name alone. */
const USUAL: Values = {
  name: "",
  size: USUAL_SIZE,
  maxHitPoints: 10,
  armorClass: 10,
  speed: 6,
  darkvision: 0,
};

const FIELDS = ["name", "maxHitPoints", "armorClass", "speed", "darkvision"] as const;
type Field = (typeof FIELDS)[number];

/** What is typed: a number can be missing for a moment. */
type Typed = { [Key in keyof Values]: Values[Key] | (Values[Key] extends number ? null : never) };
/** The browser does not send the form while a number is missing. */
const complete = (typed: Typed): Values => ({
  name: typed.name,
  size: typed.size ?? USUAL.size,
  maxHitPoints: typed.maxHitPoints ?? USUAL.maxHitPoints,
  armorClass: typed.armorClass ?? USUAL.armorClass,
  speed: typed.speed ?? USUAL.speed,
  darkvision: typed.darkvision ?? USUAL.darkvision,
});

function Fields({
  values,
  onChange,
  form,
  isTemplate,
}: {
  values: Typed;
  onChange: (values: Typed) => void;
  form: FormState<Field>;
  isTemplate: boolean;
}) {
  const { t } = useTranslation();
  const { distanceUnit } = useGm().state.campaign;
  const set = (fields: Partial<Typed>) => onChange({ ...values, ...fields });
  const whole = (field: "maxHitPoints" | "armorClass", min: number, max: number) => ({
    label: t(`gm.creatures.${field}`),
    value: values[field],
    onChange: (value: number | null) => set({ [field]: value }),
    error: form.errorOf(field),
    required: true,
    step: 1,
    min,
    max,
  });
  const distance = (field: "speed" | "darkvision") => ({
    label: t(`gm.creatures.${field}.${distanceUnit}`),
    value: toUnit(values[field], distanceUnit),
    onChange: (value: number | null) => set({ [field]: toSquares(value, distanceUnit) }),
    error: form.errorOf(field),
    required: true,
    min: 0,
    max: MAX_DISTANCE * distancePerSquare(distanceUnit),
  });
  return (
    <>
      <TextField
        label={t("gm.creatures.name")}
        hint={t(isTemplate ? "gm.creatures.templateNameHint" : "gm.creatures.nameHint")}
        value={values.name}
        onChange={(name) => set({ name })}
        error={form.errorOf("name")}
        maxLength={MAX_NAME_LENGTH}
        autoComplete="off"
        required
      />
      <div className="creature-numbers">
        <NumberField {...whole("maxHitPoints", 1, MAX_HIT_POINTS)} />
        <NumberField {...whole("armorClass", 0, MAX_ARMOR_CLASS)} />
        <NumberField {...distance("speed")} />
        <NumberField {...distance("darkvision")} />
      </div>
      <SizeSelect
        label={t("gm.creatures.size")}
        value={values.size ?? USUAL_SIZE}
        hasSame={false}
        onChange={(size) => set({ size })}
      />
      <p className="field-hint">{t("gm.creatures.onlyYou")}</p>
    </>
  );
}

const toUnit = (squares: number | null, unit: DistanceUnit) =>
  squares === null ? null : Math.round(squares * distancePerSquare(unit) * 100) / 100;
const toSquares = (distance: number | null, unit: DistanceUnit) =>
  distance === null ? null : distance / distancePerSquare(unit);

interface Picture {
  readonly imageId: string;
  readonly name: string;
}

export function NewCreature({ kind, onClose }: { kind: NewKind; onClose: () => void }) {
  const { t } = useTranslation();
  const { send, creatures } = useGm();
  const { uploadInitials } = useCreatureCommands();
  const [values, setValues] = useState<Typed>(USUAL);
  const [pictures, setPictures] = useState<readonly Picture[]>([]);
  const uploads = useUploads(({ id: imageId }, { file }) => {
    const name = sceneNameFrom(file.name) || t("gm.creatures.appearance");
    setPictures((all) => [...all, { imageId, name }]);
    return Promise.resolve({ ok: true, value: undefined });
  });

  const form = useForm({
    send: async () => {
      const { name, size, ...numbers } = complete(values);
      let looks = pictures;
      if (looks.length === 0) {
        const image = await uploadInitials(name);
        if (!image.ok) return image;
        looks = [{ imageId: image.value.id, name: t("gm.creatures.initials") }];
      }
      const fields = {
        name,
        ...numbers,
        gmNotes: "",
        initiativeBonus: 0,
        appearances: looks.map((look, index) =>
          index === 0 && size !== USUAL_SIZE ? { ...look, size } : look,
        ),
      };
      return send(
        kind === "monster_template"
          ? { type: "create_monster_template", ...fields }
          : { type: "create_creature", kind, ...fields },
        { isSilent: true },
      );
    },
    onDone: ({ createdIds: [id] }) => {
      onClose();
      if (id !== undefined) creatures.select(id);
    },
    fields: FIELDS,
  });

  return (
    <Form
      form={uploads.isBusy ? { ...form, submit: (event) => event.preventDefault() } : form}
      submitLabel={t(uploads.isBusy ? "gm.creatures.waitUploads" : "gm.creatures.create")}
      onCancel={onClose}
    >
      <Fields
        values={values}
        onChange={setValues}
        form={form}
        isTemplate={kind === "monster_template"}
      />
      <div className="creature-pictures">
        <h3>{t("gm.creatures.pictures")}</h3>
        <p className="field-hint">{t("gm.creatures.picturesHint")}</p>
        {pictures.length > 0 && (
          <ul>
            {pictures.map(({ imageId, name }) => (
              <li key={imageId}>
                <Thumbnail
                  imageId={imageId}
                  name={values.name}
                  kind={kind === "character" ? "character" : "monster"}
                />
                <span>{name}</span>
                <Button
                  aria-label={t("gm.creatures.removePicture", { name })}
                  onClick={() =>
                    setPictures((all) => all.filter((other) => other.imageId !== imageId))
                  }
                >
                  <span aria-hidden="true">×</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        <UploadList uploads={uploads} />
        <FileButton kind="secondary" isMultiple onFile={(file) => uploads.add([file])}>
          {t("gm.creatures.addPictures")}
        </FileButton>
      </div>
    </Form>
  );
}

export function EditCreature({ owner, onClose }: { owner: Owner; onClose: () => void }) {
  const { t } = useTranslation();
  const { state, send } = useGm();
  const { sendAll, redrawInitials } = useCreatureCommands();
  const { entity } = owner;
  const saved: Values = {
    name: entity.name,
    size: sizeOf(entity),
    maxHitPoints: "hitPoints" in entity ? entity.hitPoints.max : entity.maxHitPoints,
    armorClass: entity.armorClass,
    speed: entity.speed,
    darkvision: entity.darkvision,
  };
  const [values, setValues] = useState<Typed>(saved);
  /** To send only what was changed here: another window can change the rest. */
  const [opened] = useState(saved);

  const save = async (): Promise<Result<unknown>> => {
    const next = complete(values);
    const changes = Object.fromEntries(
      FIELDS.filter((field) => next[field] !== opened[field]).map((field) => [field, next[field]]),
    );
    if (Object.keys(changes).length > 0) {
      const answer = await send(
        owner.kind === "creature"
          ? { type: "edit_creature", creatureId: entity.id, changes }
          : { type: "edit_monster_template", templateId: entity.id, changes },
        { isSilent: true },
      );
      if (!answer.ok) return inFields(answer);
    }
    if (next.size !== opened.size) {
      const answer = await sendAll(resize(owner, next.size, state.tokens), { isSilent: true });
      if (!answer.ok) return answer;
    }
    if (next.name === opened.name) return { ok: true, value: undefined };
    return redrawInitials(entity.id, { isSilent: true });
  };
  const form = useForm({ send: save, onDone: onClose, fields: FIELDS });

  return (
    <Form form={form} submitLabel={t("common.save")} onCancel={onClose}>
      <Fields
        values={values}
        onChange={setValues}
        form={form}
        isTemplate={owner.kind === "monster_template"}
      />
      {owner.kind === "monster_template" && (
        <p className="field-hint">{t("gm.creatures.editTemplateHint")}</p>
      )}
    </Form>
  );
}

/** The fields of the form are inside `changes` in the command. */
function inFields<Value>(result: Result<Value>): Result<Value> {
  if (result.ok || result.error.code !== "invalid_message") return result;
  const { params } = result.error;
  const errors = params.errors.map((error) =>
    error.path[0] === "changes" ? { ...error, path: error.path.slice(1) } : error,
  );
  return { ok: false, error: { ...result.error, params: { ...params, errors } } };
}
