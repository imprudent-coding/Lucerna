import type { Creature } from "@lucerna/schema";
import type { TFunction } from "i18next";
import type { ComponentType, ReactNode } from "react";
import type { SceneToken } from "../map/map-model.ts";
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
  /** The tokens can be dragged while it is active. */
  readonly movesTokens?: boolean;
  /**
   * Rendered over the map while the tool is active. It follows the pointer with `useMapEvents`, and
   * draws with `MapOverlay`.
   */
  readonly Active?: ComponentType;
  /**
   * The arrows are for it, or move the view to help it. No token can be selected meanwhile, or the
   * arrows would move it.
   */
  readonly usesArrows?: boolean;
  /** The map has the focus when it starts, for a tool that uses Enter: on a button it would press it. */
  readonly takesFocus?: boolean;
  /** It shows a `ToolPanel`, which takes the place of the panel on the right. */
  readonly hasPanel?: boolean;
  /** It prepares the scene: the keys that change what the players see do nothing meanwhile. */
  readonly pausesPlay?: boolean;
  /** What the keys do on the map, for screen readers, in the place of the usual description. */
  readonly mapHelp?: (t: TFunction) => string;
}

/** A button that does one thing at once. */
export interface ActionTool extends Tool {
  readonly kind: "action";
  /** It selects tokens, so it is off while `canSelect` is false. */
  readonly selects?: boolean;
  readonly run: (gm: Gm) => void;
}

export type GmTool = ModeTool | ActionTool;

/** A tab of the panel on the right. */
export interface GmPanel extends Extension {
  readonly Content: ComponentType;
}

/** One of the entries that an action has in the menu of a token. */
export interface TokenChoice {
  readonly label: string;
  readonly icon?: ReactNode;
  readonly isChecked?: boolean;
  readonly isDangerous?: boolean;
  readonly run: () => void;
}

/** An entry of the menu of a token. */
export interface TokenAction extends Extension {
  /** Its shortcut for the selected token: the first is shown, the others do the same. */
  readonly keys?: readonly string[];
  /** The entries of the menu, in the place of one with the name of the action. */
  readonly choices?: (gm: Gm, token: SceneToken, t: TFunction) => readonly TokenChoice[];
  readonly isDangerous?: boolean;
  /** Also done by a double click and by Enter. Of more than one, the first. */
  readonly isMain?: boolean;
  /** Absent for every token. */
  readonly isFor?: (token: SceneToken) => boolean;
  readonly run: (gm: Gm, token: SceneToken) => void;
  /** For several selected tokens at once. Without it, it is only for one. */
  readonly group?: {
    /** Its entries in their menu. */
    readonly choices: (
      gm: Gm,
      tokens: readonly SceneToken[],
      t: TFunction,
    ) => readonly TokenChoice[];
    /** What its keys do. */
    readonly run: (gm: Gm, tokens: readonly SceneToken[]) => void;
  };
}

/** What the combat panel shows besides the order and the turn. Each place is optional. See note 0032. */
export interface CombatPart extends Omit<Extension, "name"> {
  /** In the row of each creature of the order, under its name. */
  readonly Row?: ComponentType<{ creature: Creature }>;
  /** About the creature whose turn it is, over the order. */
  readonly Turn?: ComponentType<{ creature: Creature }>;
  /** Under the order, for the creatures in `creatures.selectedIds` of `useGm()`. */
  readonly Selected?: ComponentType;
}

/** The default exports of some modules, in order. */
function collect<Item extends Omit<Extension, "name">>(
  modules: Record<string, { default: Item }>,
): Item[] {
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
export const TOKEN_ACTIONS = collect(
  import.meta.glob<{ default: TokenAction }>("./token-actions/*/index.tsx", { eager: true }),
);
export const COMBAT_PARTS = collect(
  import.meta.glob<{ default: CombatPart }>("./combat/parts/*/index.tsx", { eager: true }),
);
