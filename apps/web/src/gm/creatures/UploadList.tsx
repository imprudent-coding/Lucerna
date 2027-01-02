import { useTranslation } from "react-i18next";
import { Button } from "../../components/buttons.tsx";
import { useErrorText } from "../../components/error-text.ts";
import type { useUploads } from "./use-uploads.ts";

/** The pictures that are not ready: how much was sent, or what is wrong. */
export function UploadList({
  uploads: { uploads, remove, retry },
}: {
  uploads: ReturnType<typeof useUploads>;
}) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  return (
    <ul className="uploads" aria-label={t("gm.creatures.uploads")}>
      {uploads.map((upload) => {
        const { id, file, progress, error } = upload;
        return (
          <li key={id}>
            <span className="uploads-name">{file.name}</span>
            {error ? (
              <p className="field-error" role="alert">
                {errorText(error)}
              </p>
            ) : progress === null ? (
              <p className="field-hint">{t("gm.creatures.uploadWaiting")}</p>
            ) : (
              // Without a value while the server works, as it does not say how much is left.
              <progress
                aria-label={t("gm.creatures.uploading", { name: file.name })}
                {...(progress < 1 && { value: progress })}
              />
            )}
            {error && <Button onClick={() => retry(upload)}>{t("common.retry")}</Button>}
            <Button onClick={() => remove(id)}>
              {t(error ? "common.close" : "common.cancel")}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
