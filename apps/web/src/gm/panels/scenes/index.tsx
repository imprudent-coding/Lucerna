import type { Scene } from "@lucerna/schema";
import { hasProvisionalGrid, sortScenes } from "@lucerna/table";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { IconButton } from "../../../components/buttons.tsx";
import { ConfirmDialog, Dialog } from "../../../components/dialogs.tsx";
import { TextField } from "../../../components/fields.tsx";
import { Form, useForm } from "../../../components/form.tsx";
import { MenuButton } from "../../../components/menu.tsx";
import type { GmPanel } from "../../extensions.ts";
import { useGm } from "../../gm-context.ts";
import { ScreenIcon } from "../../players-screen/icons.tsx";
import { NewSceneButton } from "../../scenes/NewSceneButton.tsx";

type Open = { action: "rename" | "delete"; scene: Scene } | null;

/** The scenes of the campaign. The one on this map and the one of the players can be different. */
function ScenesPanel() {
  const { t } = useTranslation();
  const { state, scene: current, openScene, showScene, importMap, send } = useGm();
  const [open, setOpen] = useState<Open>(null);
  const [announcement, setAnnouncement] = useState("");
  const close = () => setOpen(null);
  const scenes = sortScenes(state.scenes);
  const shown = state.scene;

  const move = async (index: number, by: -1 | 1) => {
    const ids = scenes.map(({ id }) => id);
    const [moved] = ids.splice(index, 1);
    const name = scenes[index]?.name;
    if (moved === undefined || name === undefined) return;
    ids.splice(index + by, 0, moved);
    const answer = await send({ type: "reorder_scenes", sceneIds: ids });
    if (!answer.ok) return;
    setAnnouncement(t("gm.scenes.moved", { name, place: index + by + 1, count: ids.length }));
  };

  return (
    <>
      <p className="scenes-shown">
        {shown ? t("gm.scenes.playersSee", { name: shown.name }) : t("gm.scenes.playersSeeNothing")}
      </p>
      <div className="actions">
        <NewSceneButton />
      </div>
      <p className="gm-panel-help scenes-help">{t("gm.scenes.help")}</p>
      <ul className="gm-list">
        {scenes.map((scene, index) => (
          <li key={scene.id} className="scenes-item">
            <button
              type="button"
              aria-pressed={scene.id === current?.id}
              onClick={() => openScene(scene.id)}
            >
              <span className="scenes-name">{scene.name}</span>
              {hasProvisionalGrid(scene) && (
                <span className="scenes-badge scenes-badge-todo">{t("gm.scenes.noGrid")}</span>
              )}
              {scene.id === shown?.id && (
                <span className="scenes-badge">{t("gm.scenes.shown")}</span>
              )}
            </button>
            {scene.id !== shown?.id && (
              <IconButton
                label={t("gm.players.showNamed", { name: scene.name })}
                icon={<ScreenIcon />}
                tooltipSide="bottom-left"
                onClick={() => showScene(scene.id)}
              />
            )}
            <MenuButton
              label={t("common.actionsFor", { name: scene.name })}
              isFloating
              items={[
                { label: t("gm.scenes.rename"), onSelect: () => setOpen({ action: "rename", scene }) }, // prettier-ignore
                { label: t("gm.scenes.replace"), onSelect: () => importMap(null, scene.id) },
                { label: t("gm.scenes.moveUp"), isDisabled: index === 0, onSelect: () => void move(index, -1) }, // prettier-ignore
                { label: t("gm.scenes.moveDown"), isDisabled: index === scenes.length - 1, onSelect: () => void move(index, 1) }, // prettier-ignore
                { label: t("gm.scenes.delete"), isDangerous: true, onSelect: () => setOpen({ action: "delete", scene }) }, // prettier-ignore
              ]}
            >
              <span aria-hidden="true">⋯</span>
            </MenuButton>
          </li>
        ))}
      </ul>
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      {open?.action === "rename" && <RenameDialog scene={open.scene} onClose={close} />}
      {open?.action === "delete" && (
        <ConfirmDialog
          title={t("gm.scenes.confirmDelete", { name: open.scene.name })}
          confirmLabel={t("gm.scenes.deleteSubmit")}
          onClose={close}
          onConfirm={() =>
            send({ type: "delete_scene", sceneId: open.scene.id }, { isSilent: true })
          }
        >
          <p>{t("gm.scenes.deleteHelp")}</p>
          {open.scene.id === shown?.id && (
            <p>
              <strong>{t("gm.scenes.deleteShown")}</strong>
            </p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}

function RenameDialog({ scene, onClose }: { scene: Scene; onClose: () => void }) {
  const { t } = useTranslation();
  const { send } = useGm();
  const [name, setName] = useState(scene.name);
  const form = useForm({
    send: () => send({ type: "rename_scene", sceneId: scene.id, name }, { isSilent: true }),
    onDone: onClose,
    fields: ["name"],
  });
  return (
    <Dialog title={t("gm.scenes.renameTitle", { name: scene.name })} onClose={onClose}>
      <Form form={form} submitLabel={t("common.save")} onCancel={onClose}>
        <TextField
          label={t("gm.scenes.name")}
          value={name}
          onChange={setName}
          error={form.errorOf("name")}
          required
        />
      </Form>
    </Dialog>
  );
}

export default {
  id: "scenes",
  order: 20,
  name: (t) => t("gm.scenes.title"),
  Content: ScenesPanel,
} satisfies GmPanel;
