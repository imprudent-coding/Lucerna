import { useCallback, useState } from "react";

/** An image to upload, or null to ask for one, for a new scene or for `sceneId`. */
export interface ImportRequest {
  readonly file: File | null;
  readonly sceneId?: string;
}

export interface ImportedMap {
  readonly sceneId: string;
  readonly fileName: string;
  /** The grid must be checked. */
  readonly isNewDrawing: boolean;
}

/** One image at a time becomes a scene, and its name is kept to suggest the grid. */
export function useMapImport(
  openScene: (sceneId: string) => void,
  setMode: (modeId: string) => void,
) {
  const [importing, setImporting] = useState<ImportRequest | null>(null);
  const [fileNames, setFileNames] = useState<ReadonlyMap<string, string>>(new Map());

  const importMap = useCallback(
    (file: File | null, sceneId?: string) =>
      setImporting(sceneId === undefined ? { file } : { file, sceneId }),
    [],
  );
  const closeImport = useCallback(() => setImporting(null), []);
  const finishImport = useCallback(
    ({ sceneId, fileName, isNewDrawing }: ImportedMap) => {
      setImporting(null);
      if (!isNewDrawing) return;
      setFileNames((names) => new Map([...names, [sceneId, fileName]]));
      openScene(sceneId);
      setMode("scale");
    },
    [openScene, setMode],
  );
  const fileNameOf = useCallback((sceneId: string) => fileNames.get(sceneId), [fileNames]);
  return { importing, importMap, closeImport, finishImport, fileNameOf };
}
