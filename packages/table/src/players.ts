import { toPlayersView, type GameState, type PlayersView } from "@lucerna/schema";
import { meetMonsters, observe } from "./observe.ts";
import { Sight } from "./sight.ts";

/**
 * The view for the players' screen. `sight` only makes it faster. What the players learn from the state is
 * in the view even if no command has saved it yet, as with a campaign of an older version.
 */
export function playersView(state: GameState, sight = new Sight()): PlayersView {
  const look = state.session.visionMode === "everything" ? meetMonsters : observe;
  const { state: observed, tokenIds } = look(state, sight);
  const walls = observed.scene && sight.wallsOf(observed.scene);
  return toPlayersView(observed, walls, { tokenIds });
}

/**
 * The uploaded files that the players' screen can load. They come from the view, so they are never
 * more than what it names. While the screen is frozen, use the last view sent before.
 */
export function playersFileIds(view: PlayersView): Set<string> {
  if (view.stage === "frozen") return new Set();
  const ids = new Set(view.preload);
  if (view.stage === "curtain") {
    if (view.imageId !== undefined) ids.add(view.imageId);
    return ids;
  }
  const { scene, creatures } = view;
  for (const { imageId } of creatures) if (imageId !== undefined) ids.add(imageId);
  if (scene) ids.add(scene.image.fileId);
  for (const effect of scene?.effects ?? []) {
    if (effect.type === "animation" && effect.source.type === "video")
      ids.add(effect.source.fileId);
  }
  return ids;
}
