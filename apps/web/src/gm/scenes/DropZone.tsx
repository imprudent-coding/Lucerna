import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNotify } from "../../components/notifications.tsx";
import { useGm } from "../gm-context.ts";

const hasFiles = ({ dataTransfer }: DragEvent) => dataTransfer?.types.includes("Files") === true;
const isBusy = () => document.querySelector("dialog[open]") !== null;

/** An image dropped anywhere on the window becomes a scene. */
export function DropZone() {
  const { t } = useTranslation();
  const { importMap } = useGm();
  const notify = useNotify();
  const [isOver, setIsOver] = useState(false);

  const drop = useRef<(files: readonly File[]) => void>(() => {});
  useEffect(() => {
    drop.current = (files) => {
      const [file] = files;
      if (files.length > 1) notify.info(t("gm.scenes.dropOne"));
      else if (file) importMap(file);
    };
  });

  useEffect(() => {
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      // Otherwise the browser would leave the page and open the file.
      event.preventDefault();
      if (isBusy() && event.dataTransfer) event.dataTransfer.dropEffect = "none";
      setIsOver(!isBusy());
    };
    const leave = (event: DragEvent) => {
      // It also leaves each element that it goes over.
      if (event.relatedTarget === null) setIsOver(false);
    };
    const end = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setIsOver(false);
      if (!isBusy()) drop.current([...(event.dataTransfer?.files ?? [])]);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", end);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", end);
    };
  }, []);

  return isOver && <p className="drop-zone">{t("gm.scenes.drop")}</p>;
}
