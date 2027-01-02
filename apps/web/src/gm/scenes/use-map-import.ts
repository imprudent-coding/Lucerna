import type { Grid, Scene } from "@lucerna/schema";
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
  /** The provisional one of a new scene. */
  readonly grid?: Grid;
}

const isSame = (a: Grid, b: Grid) =>
  a.size === b.size && a.offsetX === b.offsetX && a.offsetY === b.offsetY;

/** One image at a time becomes a scene, and its name is kept to suggest the grid. */
export function useMapImport(
  openScene: (sceneId: string) => void,
  setMode: (modeId: string) => void,
) {
  const [importing, setImporting] = useState<ImportRequest | null>(null);
  /** Those whose grid is not confirmed yet. */
  const [drawings, setDrawings] = useState<ReadonlyMap<string, ImportedMap>>(new Map());

  const importMap = useCallback(
    (file: File | null, sceneId?: string) =>
      setImporting(sceneId === undefined ? { file } : { file, sceneId }),
    [],
  );
  const closeImport = useCallback(() => setImporting(null), []);
  const finishImport = useCallback(
    (map: ImportedMap) => {
      setImporting(null);
      if (!map.isNewDrawing) return;
      setDrawings((current) => new Map([...current, [map.sceneId, map]]));
      openScene(map.sceneId);
      setMode("scale");
    },
    [openScene, setMode],
  );
  const fileNameOf = useCallback(
    ({ id, grid }: Scene) => {
      const map = drawings.get(id);
      // Another window can have confirmed one.
      return map && (!map.grid || isSame(map.grid, grid)) ? map.fileName : undefined;
    },
    [drawings],
  );
  const confirmGrid = useCallback(
    (sceneId: string) =>
      setDrawings((current) => new Map([...current].filter(([id]) => id !== sceneId))),
    [],
  );
  return { importing, importMap, closeImport, finishImport, fileNameOf, confirmGrid };
}
