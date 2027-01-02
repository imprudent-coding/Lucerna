import { gridFromName } from "@lucerna/engine";
import type { ImageSize, Scene } from "@lucerna/schema";
import { provisionalGrid } from "@lucerna/table";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BackendError } from "../../backend/backend.ts";
import { useBackend } from "../../backend/context.tsx";
import { Button } from "../../components/buttons.tsx";
import { Dialog, useDialogLock } from "../../components/dialogs.tsx";
import { useErrorText } from "../../components/error-text.ts";
import { useNotify } from "../../components/notifications.tsx";
import { useGm } from "../gm-context.ts";
import { FileButton } from "./FileButton.tsx";
import { checkImageFile, sceneNameFrom } from "./image-file.ts";
import type { ImportedMap, ImportRequest } from "./use-map-import.ts";

/** Of a copy of the same image in another size. */
const SAME_PROPORTIONS = 0.01;

type Status =
  | { phase: "choosing" }
  /** From 0 to 1. At the end the server converts the image. */
  | { phase: "uploading"; progress: number }
  | { phase: "saving" }
  | { phase: "failed"; error: BackendError };

interface MapImportProps {
  request: ImportRequest;
  onClose: () => void;
  onDone: (map: ImportedMap) => void;
}

/** Uploads an image and makes a scene of it, or gives it to a scene. Closing it cancels the upload. */
export function MapImport(props: MapImportProps) {
  const { t } = useTranslation();
  const { state } = useGm();
  const { sceneId } = props.request;
  const scene = state.scenes.find(({ id }) => id === sceneId);
  return (
    <Dialog
      title={scene ? t("gm.scenes.replaceTitle", { name: scene.name }) : t("gm.scenes.new")}
      onClose={props.onClose}
    >
      <Content {...props} scene={scene} />
    </Dialog>
  );
}

function Content({
  request,
  scene,
  onClose,
  onDone,
}: MapImportProps & { scene: Scene | undefined }) {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const { state, send } = useGm();
  const errorText = useErrorText();
  const notify = useNotify();
  /** A new object starts again, also with the same file. */
  const [job, setJob] = useState(() => request.file && { file: request.file });
  const [status, setStatus] = useState<Status>({ phase: "choosing" });
  useDialogLock(status.phase === "saving");

  const run = async (file: File, signal: AbortSignal) => {
    const show = (next: Status) => {
      if (!signal.aborted) setStatus(next);
    };
    show({ phase: "uploading", progress: 0 });
    const problem = await checkImageFile(file, "map");
    if (problem) return show({ phase: "failed", error: problem });
    if (signal.aborted) return;
    const upload = await requests.uploadImage(state.campaign.id, "map", file, {
      signal,
      onProgress: (progress) => show({ phase: "uploading", progress }),
    });
    if (signal.aborted) return;
    if (!upload.ok) return show({ phase: "failed", error: upload.error });
    show({ phase: "saving" });
    const { id: imageId, ...size } = upload.value;

    if (request.sceneId !== undefined) {
      const answer = await send(
        { type: "set_scene_image", sceneId: request.sceneId, imageId },
        { isSilent: true },
      );
      if (!answer.ok) return show({ phase: "failed", error: answer.error });
      const isNewDrawing = !scene || !hasSameProportions(scene.image, size);
      if (!isNewDrawing) notify.info(t("gm.scenes.replaced", { name: scene.name }));
      return onDone({ sceneId: request.sceneId, fileName: file.name, isNewDrawing });
    }
    const grid = gridFromName(file.name, size)?.grid ?? provisionalGrid(size);
    const answer = await send(
      {
        type: "create_scene",
        name: sceneNameFrom(file.name) || t("gm.scenes.unnamed"),
        imageId,
        grid,
      },
      { isSilent: true },
    );
    if (!answer.ok) return show({ phase: "failed", error: answer.error });
    const [sceneId] = answer.value.createdIds;
    if (sceneId === undefined) return onClose();
    onDone({ sceneId, fileName: file.name, isNewDrawing: true, grid });
  };
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    if (!job) return;
    const controller = new AbortController();
    void latest.current(job.file, controller.signal);
    return () => controller.abort();
  }, [job]);

  const isReplacing = request.sceneId !== undefined;
  const isRefused =
    status.phase === "failed" &&
    status.error.code === "invalid_message" &&
    status.error.params.errors.some(({ code }) => code === "aspect_ratio_mismatch");
  const choose = (
    <FileButton onFile={(file) => setJob({ file })}>
      {t(job ? "gm.scenes.chooseOther" : "gm.scenes.choose")}
    </FileButton>
  );

  return (
    <div className="map-import">
      {job && <p className="map-import-file">{job.file.name}</p>}
      {status.phase === "choosing" && isReplacing && !job && (
        <>
          <p>{t("gm.scenes.replaceHelp")}</p>
          <p>{t("gm.scenes.replaceLimits")}</p>
        </>
      )}
      {status.phase === "uploading" && (
        // Without a value while the server works, as it does not say how much is left.
        <progress
          aria-label={t("gm.scenes.uploading")}
          {...(status.progress < 1 && { value: status.progress })}
        />
      )}
      <p role="status">
        {status.phase === "uploading" &&
          t(status.progress < 1 ? "gm.scenes.uploading" : "gm.scenes.converting")}
        {status.phase === "saving" && t("gm.scenes.saving")}
      </p>
      {status.phase === "failed" && (
        <div role="alert">
          <p className="field-error">{errorText(status.error)}</p>
          {isRefused && <p>{t("gm.scenes.replaceRefused")}</p>}
        </div>
      )}
      <div className="dialog-actions">
        <Button isBlocked={status.phase === "saving"} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        {status.phase === "failed" && job && status.error.code === "connection_lost" && (
          <Button onClick={() => setJob({ file: job.file })}>{t("common.retry")}</Button>
        )}
        {(status.phase === "failed" || !job) && choose}
      </div>
    </div>
  );
}

function hasSameProportions(a: ImageSize, b: ImageSize): boolean {
  const ratio = (a.width * b.height) / (a.height * b.width);
  return Math.abs(ratio - 1) <= SAME_PROPORTIONS;
}
