import { MAX_NAME_LENGTH, type Appearance } from "@lucerna/schema";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { TextField } from "../../components/fields.tsx";
import { MenuButton } from "../../components/menu.tsx";
import { useGm } from "../gm-context.ts";
import { FileButton } from "../scenes/FileButton.tsx";
import { ACCEPTED_IMAGES, sceneNameFrom } from "../scenes/image-file.ts";
import { isInitials } from "./initials.ts";
import {
  findOwner,
  looksOf,
  makeDefault,
  removeAppearance,
  resize,
  sizeOf,
  type Owner,
} from "./model.ts";
import { SizeSelect } from "./SizeSelect.tsx";
import { Thumbnail } from "./Thumbnail.tsx";
import { UploadList } from "./UploadList.tsx";
import { useCreatureCommands } from "./use-creature-commands.ts";
import { useUploads } from "./use-uploads.ts";

/** Each change is saved at once. */
export function Appearances({ owner }: { owner: Owner }) {
  const { t, i18n } = useTranslation();
  const { state, send, getState } = useGm();
  const { sendAll } = useCreatureCommands();
  const group = useId();
  const { entity } = owner;
  const { appearances, defaultAppearanceId } = entity;
  const ref = { kind: owner.kind, id: entity.id };
  const activeId = "activeAppearanceId" in entity ? entity.activeAppearanceId : null;
  const input = useRef<HTMLInputElement>(null);
  const [replacedId, setReplacedId] = useState<string>();

  const edit = (
    appearanceId: string,
    changes: Partial<Pick<Appearance, "name" | "imageId">> & { size?: number | null },
  ) =>
    // prettier-ignore
    send({ type: "edit_appearance", owner: ref, appearanceId, changes });

  const uploads = useUploads(({ id: imageId }, { file, appearanceId }) => {
    if (appearanceId !== undefined) return edit(appearanceId, { imageId });
    const name = sceneNameFrom(file.name) || t("gm.creatures.appearance");
    // As it is now, after the picture before this one.
    const [only, ...others] = findOwner(getState(), entity.id)?.entity.appearances ?? [];
    // The first picture takes the place of the initials.
    if (only && others.length === 0 && isInitials(only, i18n)) {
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
                <NameField
                  // A name that changed elsewhere takes the place of what was typed.
                  key={name}
                  name={name}
                  onSave={(next) => void edit(id, { name: next })}
                />
                {isDefault ? (
                  <SizeSelect
                    label={t("gm.creatures.size")}
                    value={sizeOf(entity)}
                    hasSame={false}
                    onChange={(next) => void sendAll(resize(owner, next, state.tokens))}
                  />
                ) : (
                  <SizeSelect
                    label={t("gm.creatures.size")}
                    value={size ?? null}
                    hasSame
                    onChange={(next) => void edit(id, { size: next })}
                  />
                )}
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
                    onChange={() => void sendAll(makeDefault(owner, id))}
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
                    label: t("gm.creatures.removeAppearance"),
                    isDangerous: true,
                    isDisabled: appearances.length === 1,
                    onSelect: () => void sendAll(removeAppearance(owner, id)),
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
