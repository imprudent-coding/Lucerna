import type { PlayersView } from "@lucerna/schema";
import { toPlayersMapModel } from "../map/map-model.ts";
import { marksOfView, tokenMarksOf, type TokenMarks } from "../markers/seriousness.ts";
import type { ImageSource, MapModel } from "../rendering/map-view.ts";
import type { PlayersSight } from "./players-sight.ts";

/** The map with the fog, which is null only when the GM shows everything. `sight` keeps what does not change. */
export function toShownMap(
  view: PlayersView,
  findImage: (fileId: string) => ImageSource | undefined,
  sight: PlayersSight,
): (MapModel & Required<Pick<MapModel, "light" | "fog">>) | null {
  if (view.stage !== "table" || !view.scene) return null;
  const model = toPlayersMapModel(view, findImage);
  if (!model) return null;
  const { creatures, turn, scene } = view;
  const isCharacter = creatures.some(({ id, kind }) => id === turn?.creatureId && kind === "character"); // prettier-ignore
  const active = isCharacter
    ? scene.tokens.find(({ creatureId }) => creatureId === turn?.creatureId)?.id
    : undefined;
  const tokens = model.tokens.map((token) => ({ ...token, isActive: token.id === active }));
  return { ...model, tokens, ...sight.update(view, scene) };
}

/** The state of the creatures on the map, by token, from what the players receive. */
export function toShownMarks(view: PlayersView): ReadonlyMap<string, TokenMarks> {
  if (view.stage !== "table") return new Map();
  const byId = new Map(view.creatures.map((creature) => [creature.id, creature]));
  return new Map(
    (view.scene?.tokens ?? []).flatMap(({ id, creatureId }) => {
      const creature = byId.get(creatureId);
      const marks = creature && tokenMarksOf(marksOfView(creature));
      return marks ? [[id, marks] as const] : [];
    }),
  );
}
