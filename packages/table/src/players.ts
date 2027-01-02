import {
  toPlayersView,
  type GameState,
  type PlayersView,
  type PlayersWalls,
} from "@lucerna/schema";

/**
 * The view for the players' screen. Until phase 4 it shows the whole map without fog, whatever
 * vision mode is stored, because the GM cannot change it yet.
 */
export function playersView(state: GameState, walls?: PlayersWalls): PlayersView {
  const session = { ...state.session, visionMode: "everything" as const };
  return toPlayersView({ ...state, session, exploration: undefined }, walls);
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
