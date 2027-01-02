import { MAX_NAME_LENGTH } from "@lucerna/schema";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { TextField } from "../../components/fields.tsx";
import { MenuButton } from "../../components/menu.tsx";
import { useGm } from "../gm-context.ts";
import { FileButton } from "../scenes/FileButton.tsx";
import { ACCEPTED_IMAGES, sceneNameFrom } from "../scenes/image-file.ts";
import { findOwner, looksOf, type Owner } from "./model.ts";
import { SizeSelect } from "./SizeSelect.tsx";
import { Thumbnail } from "./Thumbnail.tsx";
import { UploadList } from "./UploadList.tsx";
import { useUploads } from "./use-uploads.ts";

/** Each change is saved at once. */
export function Appearances({ owner }: { owner: Owner }) {
  const { t } = useTranslation();
  const { send, getState } = useGm();
  const group = useId();
  const { entity } = owner;
  const { appearances, defaultAppearanceId } = entity;
  const ref = { kind: owner.kind, id: entity.id };
  const activeId = "activeAppearanceId" in entity ? entity.activeAppearanceId : null;
  const input = useRef<HTMLInputElement>(null);
  const [replacedId, setReplacedId] = useState<string>();

  const edit = (
    appearanceId: string,
    changes: { name?: string; imageId?: string | null; size?: number | null },
  ) =>
    // prettier-ignore
    send({ type: "edit_appearance", owner: ref, appearanceId, changes });

  const setDefault = (defaultAppearanceId: string) =>
    send(
      owner.kind === "creature"
        ? { type: "edit_creature", creatureId: entity.id, changes: { defaultAppearanceId } }
        : {
            type: "edit_monster_template",
            templateId: entity.id,
            changes: { defaultAppearanceId },
          },
    );

  const uploads = useUploads(({ id: imageId }, { file, appearanceId }) => {
    if (appearanceId !== undefined) return edit(appearanceId, { imageId });
    const name = sceneNameFrom(file.name) || t("gm.creatures.appearance");
    // As it is now, after the picture before this one.
    const [only, ...others] = findOwner(getState(), entity.id)?.entity.appearances ?? [];
    // The first picture takes the place of the initials.
    if (only && others.length === 0 && only.imageId === undefined) {
      return edit(only.id, { imageId, name });
    }
    return send({ type: "add_appearance", owner: ref, appearance: { name, imageId } });
  });

  return (
    <div className="appearances">
      <p>
        {t(
          owner.kind === "creature"
            ? "gm.creatures.appearancesHelp"
            : "gm.creatures.templateAppearancesHelp",
        )}
      </p>
      <FileButton isMultiple onFile={(file) => uploads.add([file])}>
        {t("gm.creatures.addPictures")}
      </FileButton>
      <input
        ref={input}
        type="file"
        accept={ACCEPTED_IMAGES}
        hidden
        onChange={({ target }) => {
          const files = [...(target.files ?? [])];
          target.value = "";
          if (replacedId !== undefined) uploads.add(files, replacedId);
        }}
      />
      <UploadList uploads={uploads} />
      <ul className="appearances-list">
        {appearances.map((appearance) => {
          const { id, name, imageId, size } = appearance;
          const isDefault = id === defaultAppearanceId;
          return (
            <li key={id}>
              <Thumbnail imageId={imageId} name={entity.name} kind={looksOf(owner)} />
              <div className="appearances-fields">
                <NameField name={name} onSave={(next) => void edit(id, { name: next })} />
                <SizeSelect
                  label={t("gm.creatures.size")}
                  value={size ?? null}
                  hasSame
                  onChange={(next) => void edit(id, { size: next })}
                />
                {activeId !== null && owner.kind === "creature" && (
                  <label className="check">
                    <input
                      type="radio"
                      name={`${group}-active`}
                      checked={id === activeId}
                      onChange={() => void send({ type: "set_active_appearance", creatureId: entity.id, appearanceId: id })} // prettier-ignore
                    />
                    {t("gm.creatures.active")}
                  </label>
                )}
                <label className="check">
                  <input
                    type="radio"
                    name={`${group}-default`}
                    checked={isDefault}
                    onChange={() => void setDefault(id)}
                  />
                  {t("gm.creatures.default")}
                </label>
              </div>
              <MenuButton
                label={t("common.actionsFor", { name })}
                isFloating
                items={[
                  {
                    label: t("gm.creatures.replacePicture"),
                    onSelect: () => {
                      setReplacedId(id);
                      input.current?.click();
                    },
                  },
                  {
                    label: t("gm.creatures.useInitials"),
                    isDisabled: imageId === undefined,
                    onSelect: () => void edit(id, { imageId: null }),
                  },
                  {
                    label: t("gm.creatures.removeAppearance"),
                    isDangerous: true,
                    isDisabled: appearances.length === 1,
                    onSelect: () =>
                      void send({ type: "remove_appearance", owner: ref, appearanceId: id }),
                  },
                ]}
              >
                <span aria-hidden="true">⋯</span>
              </MenuButton>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Saved when it is left, or with Enter. */
function NameField({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState(name);
  const [saved, setSaved] = useState(name);
  // A name that changed elsewhere takes the place of what was typed. A key would lose the focus.
  if (name !== saved) {
    setSaved(name);
    setTyped(name);
  }
  const save = () => {
    const next = typed.trim();
    if (next === "") setTyped(name);
    else if (next !== name) onSave(next);
  };
  return (
    <TextField
      label={t("gm.creatures.name")}
      value={typed}
      onChange={setTyped}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") save();
      }}
      maxLength={MAX_NAME_LENGTH}
      autoComplete="off"
    />
  );
}
