import { useTranslation } from "react-i18next";
import { ConfirmDialog, Dialog } from "../../components/dialogs.tsx";
import { useGm } from "../gm-context.ts";
import { AddSeveral } from "./AddSeveral.tsx";
import { Appearances } from "./Appearances.tsx";
import { EditCreature, NewCreature } from "./CreatureForm.tsx";
import { findOwner, type Owner } from "./model.ts";

/** The dialog asked from the panel or from the menu of a token. */
export function CreatureDialogs() {
  const { t } = useTranslation();
  const { state, creatures } = useGm();
  const { dialog, closeDialog } = creatures;
  if (!dialog) return null;
  if (dialog.action === "create") {
    return (
      <Dialog title={t(`gm.creatures.new.${dialog.kind}`)} onClose={closeDialog}>
        <NewCreature kind={dialog.kind} onClose={closeDialog} />
      </Dialog>
    );
  }
  const owner = findOwner(state, dialog.id);
  // Another window deleted it.
  if (!owner) return null;
  const { name } = owner.entity;
  if (dialog.action === "delete") return <DeleteDialog owner={owner} onClose={closeDialog} />;
  const titles = {
    edit: t("gm.creatures.editTitle", { name }),
    appearances: t("gm.creatures.appearancesTitle", { name }),
    addSeveral: t("gm.creatures.addSeveralTitle", { name }),
  };
  return (
    <Dialog title={titles[dialog.action]} onClose={closeDialog}>
      {dialog.action === "edit" && <EditCreature owner={owner} onClose={closeDialog} />}
      {dialog.action === "appearances" && <Appearances owner={owner} />}
      {dialog.action === "addSeveral" && owner.kind === "monster_template" && (
        <AddSeveral template={owner.entity} onClose={closeDialog} />
      )}
    </Dialog>
  );
}

function DeleteDialog({ owner, onClose }: { owner: Owner; onClose: () => void }) {
  const { t } = useTranslation();
  const { state, send } = useGm();
  const { id, name } = owner.entity;
  const count = state.tokens.filter(({ creatureId }) => creatureId === id).length;
  const isTemplate = owner.kind === "monster_template";
  return (
    <ConfirmDialog
      title={t("gm.creatures.confirmDelete", { name })}
      confirmLabel={t("gm.creatures.deleteSubmit")}
      onClose={onClose}
      onConfirm={() =>
        send(
          isTemplate
            ? { type: "delete_monster_template", templateId: id }
            : { type: "delete_creature", creatureId: id },
          { isSilent: true },
        )
      }
    >
      {isTemplate ? (
        <p>{t("gm.creatures.deleteTemplateHelp")}</p>
      ) : (
        <p>
          {count > 0
            ? t("gm.creatures.deleteTokens", { count })
            : t("gm.creatures.deleteWithoutTokens")}
        </p>
      )}
      <p>{t("gm.creatures.deleteWarning")}</p>
    </ConfirmDialog>
  );
}
