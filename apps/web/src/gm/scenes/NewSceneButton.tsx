import { useTranslation } from "react-i18next";
import { useGm } from "../gm-context.ts";
import { FileButton } from "./FileButton.tsx";

export function NewSceneButton() {
  const { t } = useTranslation();
  const { importMap } = useGm();
  return <FileButton onFile={(file) => importMap(file)}>{t("gm.scenes.new")}</FileButton>;
}
