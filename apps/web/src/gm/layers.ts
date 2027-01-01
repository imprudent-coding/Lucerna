import { createContext, use } from "react";

/** Who has a key or an event of the map that several parts ask for: the last of this list. */
const LAYERS = ["page", "panel", "tool"] as const;
type Layer = (typeof LAYERS)[number];

/**
 * `GmPage` puts it around the active tool and the panels. The order in which React runs the effects
 * says nothing about who comes first, and changes when something registers again.
 */
export const LayerContext = createContext<Layer>("page");

export const useLayer = (): Layer => use(LayerContext);

/** The entries of the strongest layer first. In one layer, the last registered first. */
export function byStrength<Entry extends { readonly layer: Layer }>(
  entries: readonly Entry[],
): Entry[] {
  return entries.toReversed().sort((a, b) => LAYERS.indexOf(b.layer) - LAYERS.indexOf(a.layer));
}

export interface Layered {
  readonly layer: Layer;
}
