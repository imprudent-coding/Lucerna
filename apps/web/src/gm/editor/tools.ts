import type { Scene } from "@lucerna/schema";
import type { TFunction } from "i18next";
import type { ComponentType, ReactNode } from "react";

/** One tool of the editor of the map. It is in a folder of its own: see docs/decisions/0026. */
export interface EditorTool {
  /** The same as its folder. */
  readonly id: string;
  /** Lower numbers come first. Leave gaps. */
  readonly order: number;
  readonly name: (t: TFunction) => string;
  readonly icon: ReactNode;
  /** Its shortcut: a digit, as the letters are for the whole screen. */
  readonly key: string;
  /**
   * Rendered in the panel while the tool is active, after its name. It follows the pointer with
   * `usePointer`, draws with `MapOverlay`, and saves with `useGm().editing`.
   */
  readonly Active: ComponentType<{ readonly scene: Scene }>;
}

export const EDITOR_TOOLS: readonly EditorTool[] = Object.values(
  import.meta.glob<{ default: EditorTool }>("./tools/*/index.tsx", { eager: true }),
)
  .map((module) => module.default)
  .sort((a, b) => a.order - b.order);
