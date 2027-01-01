import type { TFunction } from "i18next";
import type { ComponentType, ReactNode } from "react";
import type { Gm } from "./gm-context.ts";

interface Extension {
  /** The same as its folder. */
  readonly id: string;
  /** Lower numbers come first. Leave gaps. */
  readonly order: number;
  readonly name: (t: TFunction) => string;
}

interface Tool extends Extension {
  readonly icon: ReactNode;
  /** Its shortcut: the first is shown, the others do the same. See `Shortcut`. */
  readonly keys?: readonly string[];
}

/** What the pointer does on the map. One is active at a time. */
export interface ModeTool extends Tool {
  readonly kind: "mode";
  /** Rendered over the map while the tool is active. */
  readonly Active?: ComponentType;
}

/** A button that does one thing at once. */
export interface ActionTool extends Tool {
  readonly kind: "action";
  readonly run: (gm: Gm) => void;
}

export type GmTool = ModeTool | ActionTool;

/** A tab of the panel on the right. */
export interface GmPanel extends Extension {
  readonly Content: ComponentType;
}

/** The default exports of some modules, in order. */
function collect<Item extends Extension>(modules: Record<string, { default: Item }>): Item[] {
  return Object.values(modules)
    .map((module) => module.default)
    .sort((a, b) => a.order - b.order);
}

// A new folder is enough to add one: see docs/decisions/0016.
export const TOOLS = collect(
  import.meta.glob<{ default: GmTool }>("./tools/*/index.tsx", { eager: true }),
);
export const PANELS = collect(
  import.meta.glob<{ default: GmPanel }>("./panels/*/index.tsx", { eager: true }),
);
