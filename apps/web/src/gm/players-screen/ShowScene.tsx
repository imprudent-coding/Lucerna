import type { Scene } from "@lucerna/schema";
import { useTranslation } from "react-i18next";
import type { Result } from "../../backend/backend.ts";
import { Button } from "../../components/buttons.tsx";
import { ConfirmDialog } from "../../components/dialogs.tsx";
import { useGm } from "../gm-context.ts";

/** Before the players see a scene whose grid is not set yet. */
export function ConfirmShowScene({
  scene,
  onConfirm,
  onClose,
}: {
  scene: Scene;
  onConfirm: () => Promise<Result<unknown>>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { openScene, setMode } = useGm();
  return (
    <ConfirmDialog
      title={t("gm.players.confirmNoGrid", { name: scene.name })}
      confirmLabel={t("gm.players.showAnyway")}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>{t("gm.players.noGridHelp")}</p>
      <Button
        onClick={() => {
          onClose();
          openScene(scene.id);
          setMode("scale");
        }}
      >
        {t("gm.players.setGridFirst")}
      </Button>
    </ConfirmDialog>
  );
}
