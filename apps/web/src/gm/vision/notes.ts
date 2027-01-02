import type { PlayersView, TableState } from "@lucerna/schema";

export type Note =
  /** No character can look, so the map is black. */
  | { readonly id: "nobody" }
  /** Those whose view is shown see nothing. */
  | { readonly id: "blind"; readonly names: readonly string[] }
  /** The mode shows what the GM covered. */
  | { readonly id: "uncovered" };

/** What a GM could not expect of what the players see now. */
export function findNote(view: PlayersView, state: TableState): Note | null {
  if (view.stage !== "table" || !view.scene) return null;
  if (view.visionMode === "everything") {
    return state.exploration?.covered === undefined ? null : { id: "uncovered" };
  }
  const onMap = new Set(view.scene.tokens.map(({ creatureId }) => creatureId));
  const characters = view.creatures.filter(({ id, kind }) => kind === "character" && onMap.has(id));
  if (characters.length === 0) return { id: "nobody" };
  if (characters.some((creature) => creature.kind === "character" && creature.sight)) return null;
  return { id: "blind", names: characters.map(({ name }) => name) };
}
