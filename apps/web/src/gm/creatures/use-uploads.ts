import { useEffect, useRef, useState } from "react";
import type { BackendError, Result, UploadedImage } from "../../backend/backend.ts";
import { useBackend } from "../../backend/context.tsx";
import { useGm } from "../gm-context.ts";
import { checkImageFile } from "../scenes/image-file.ts";

export interface Upload {
  readonly id: number;
  readonly file: File;
  /** The appearance that takes the image, instead of a new one. */
  readonly appearanceId?: string | undefined;
  /** From 0 to 1. Null while it waits for its turn. */
  readonly progress: number | null;
  readonly error: BackendError | null;
}

let lastId = 0;

/**
 * Uploads pictures one after the other, as note 0017 asks. `onUploaded` keeps an image: if it fails,
 * the file can be tried again. What is not finished is cancelled when the component goes away.
 */
export function useUploads(
  onUploaded: (image: UploadedImage, upload: Upload) => Promise<Result<unknown>>,
) {
  const { requests } = useBackend();
  const { state } = useGm();
  const campaignId = state.campaign.id;
  const [uploads, setUploads] = useState<readonly Upload[]>([]);
  const current = uploads.find(({ error }) => error === null);

  const change = (id: number, fields: Partial<Upload>) =>
    setUploads((all) =>
      all.map((upload) => (upload.id === id ? { ...upload, ...fields } : upload)),
    );
  const remove = (id: number) => setUploads((all) => all.filter((upload) => upload.id !== id));
  const add = (files: readonly File[], appearanceId?: string) => {
    const added = files.map((file) => ({ id: ++lastId, file, appearanceId, progress: null, error: null })); // prettier-ignore
    setUploads((all) => [...all, ...added]);
  };
  const retry = (upload: Upload) => {
    remove(upload.id);
    add([upload.file], upload.appearanceId);
  };

  const run = async (upload: Upload, signal: AbortSignal) => {
    const { id, file } = upload;
    const fail = (error: BackendError) => {
      if (!signal.aborted) change(id, { error });
    };
    change(id, { progress: 0 });
    const problem = await checkImageFile(file, "token");
    if (problem) return fail(problem);
    if (signal.aborted) return;
    const image = await requests.uploadImage(campaignId, "token", file, {
      signal,
      onProgress: (progress) => {
        if (!signal.aborted) change(id, { progress });
      },
    });
    if (signal.aborted) return;
    if (!image.ok) return fail(image.error);
    const kept = await onUploaded(image.value, upload);
    if (kept.ok) remove(id);
    else fail(kept.error);
  };
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  const job = useRef(current);
  useEffect(() => {
    job.current = current;
  });
  const currentId = current?.id;
  useEffect(() => {
    if (currentId === undefined || !job.current) return;
    const controller = new AbortController();
    void latest.current(job.current, controller.signal);
    return () => controller.abort();
  }, [currentId]);

  return { uploads, isBusy: current !== undefined, add, remove, retry };
}
