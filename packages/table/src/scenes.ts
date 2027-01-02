import {
  MAX_SCENES,
  rescaleScene,
  scaleBetween,
  SCENE_FORMAT,
  SCENE_VERSION,
  type Area,
  type Changes,
  type ImageSize,
  type Opening,
  type Scene,
  type SceneError,
  type Session,
  type TableState,
} from "@lucerna/schema";
import { findImage, idMaker, type CommandContext } from "./context.ts";
import type { CommandOf } from "./handlers.ts";
import { hasProvisionalGrid, provisionalGrid } from "./provisional-grid.ts";
import { findById, findInCampaign, notApplicable, Refusal } from "./refusal.ts";

export const findScene = (state: TableState, id: string): Scene =>
  findInCampaign(state, state.scenes, "scene", id);

function invalid(error: SceneError): Refusal {
  return new Refusal({ code: "invalid_message", params: { errors: [error], truncated: false } });
}

const placeOf = ({ order = 0 }: Scene): number => order;

/** The scenes in the order chosen by the GM. */
export function sortScenes(scenes: readonly Scene[]): Scene[] {
  return scenes.toSorted((a, b) => placeOf(a) - placeOf(b));
}

export function createScene(
  state: TableState,
  { name, imageId, grid }: CommandOf<"create_scene">,
  context: CommandContext,
): Changes {
  if (state.scenes.length >= MAX_SCENES) {
    const params = { of: "count", max: MAX_SCENES } as const;
    throw invalid({ code: "out_of_range", path: [], params });
  }
  const scene: Scene = {
    id: idMaker(state, context)(),
    campaignId: state.campaign.id,
    name,
    order: Math.max(-1, ...state.scenes.map(placeOf)) + 1,
    gmNotes: "",
    image: { fileId: imageId, ...findImage(context, imageId) },
    grid,
    ambientLight: "day",
    walls: [],
    openings: [],
    lights: [],
    zones: [],
    effects: [],
  };
  return { scenes: [scene] };
}

export function editScene(state: TableState, id: string, fields: Partial<Scene>): Changes {
  return { scenes: [{ ...findScene(state, id), ...fields }] };
}

/** With its tokens, its tips and what the party saw of it. If it is shown, no scene is. */
export function deleteScene(state: TableState, id: string): Changes {
  findScene(state, id);
  const { campaign, session } = state;
  const ofScene = ({ sceneId }: { sceneId: string }) => sceneId === id;
  const tips = campaign.tips.filter((tip) => tip.scope !== "scene" || tip.sceneId !== id);
  return {
    campaign: { ...campaign, tips },
    session: withoutScene(session, id),
    deleted: {
      scenes: [id],
      tokens: state.tokens.filter(ofScene).map((token) => token.id),
      explorations: state.explorations.filter(ofScene).map(({ sceneId }) => sceneId),
    },
  };
}

function withoutScene(session: Session, id: string): Session {
  const kept = { ...(session.sceneId === id ? withScene(session, undefined) : session) };
  if (kept.preparedSceneId === id) delete kept.preparedSceneId;
  return kept;
}

/** The framing and what the players have seen are of one scene, so they go away with it. */
function withScene(session: Session, sceneId: string | undefined): Session {
  const changed = { ...session, knownCreatureIds: [] };
  delete changed.framing;
  delete changed.sceneId;
  if (session.preparedSceneId === sceneId) delete changed.preparedSceneId;
  return sceneId === undefined ? changed : { ...changed, sceneId };
}

export function showScene(state: TableState, sceneId: string): Changes {
  findScene(state, sceneId);
  if (state.session.sceneId === sceneId) return {};
  return { session: withScene(state.session, sceneId) };
}

/** The one that the players already see needs no preparation. */
export function prepareScene({ session, ...state }: TableState, id: string | null): Changes {
  const changed = { ...session };
  delete changed.preparedSceneId;
  if (id === null) return { session: changed };
  findScene({ session, ...state }, id);
  return { session: id === session.sceneId ? changed : { ...changed, preparedSceneId: id } };
}

export function reorderScenes(state: TableState, ids: readonly string[]): Changes {
  const scenes = ids.map((id) => findScene(state, id));
  // The client did not know a scene that was just added.
  if (scenes.length !== state.scenes.length) throw notApplicable();
  return { scenes: scenes.map((scene, order) => ({ ...scene, order })) };
}

/**
 * With an image of another size, everything stays on the same point of the drawing. An image with
 * other proportions is another drawing: it is accepted only if nothing is traced on the old one.
 */
export function setSceneImage(
  state: TableState,
  { sceneId, imageId }: CommandOf<"set_scene_image">,
  context: CommandContext,
): Changes {
  const scene = findScene(state, sceneId);
  const size = findImage(context, imageId);
  const image = { fileId: imageId, ...size };
  const from: ImageSize = { width: scene.image.width, height: scene.image.height };
  if (from.width === size.width && from.height === size.height) {
    return { scenes: [{ ...scene, image }] };
  }

  const { point, grid } = scaleBetween(from, size);
  const { session } = state;
  const scaleArea = ({ x, y, width, height }: Area): Area => {
    const [left, top] = point([x, y]);
    const [scaledWidth, scaledHeight] = point([width, height]);
    return { x: left, y: top, width: Math.max(1, scaledWidth), height: Math.max(1, scaledHeight) };
  };
  return {
    scenes: [
      {
        ...scene,
        ...(isBare(scene) ? { grid: grid(scene.grid) } : rescaleGeometry(scene, from, size)),
        image,
        // Scaled to other proportions, it would look like one that someone has chosen.
        ...(hasProvisionalGrid(scene) && { grid: provisionalGrid(size) }),
        effects: scene.effects.map((effect) => ({ ...effect, position: point(effect.position) })),
      },
    ],
    tokens: state.tokens
      .filter((token) => token.sceneId === sceneId)
      .map((token) => ({ ...token, position: point(token.position) })),
    session:
      session.sceneId === sceneId && session.framing
        ? { ...session, framing: scaleArea(session.framing) }
        : session,
    // Its cells are whole pixels, so it cannot be scaled exactly.
    deleted: {
      explorations: state.explorations
        .filter((exploration) => exploration.sceneId === sceneId)
        .map((exploration) => exploration.sceneId),
    },
  };
}

function isBare({ walls, openings, lights, zones, effects }: Scene): boolean {
  return [walls, openings, lights, zones, effects].every((list) => list.length === 0);
}

function rescaleGeometry(scene: Scene, image: ImageSize, size: ImageSize): Partial<Scene> {
  const { grid, walls, openings, lights, zones } = scene;
  const result = rescaleScene(
    { format: SCENE_FORMAT, version: SCENE_VERSION, image, grid, walls, openings, lights, zones },
    size,
  );
  if (!result.ok) {
    const { errors, truncated } = result;
    throw new Refusal({ code: "invalid_message", params: { errors, truncated } });
  }
  const { scene: scaled } = result;
  return {
    grid: scaled.grid,
    walls: scaled.walls,
    openings: scaled.openings,
    lights: scaled.lights,
    zones: scaled.zones,
  };
}

/** Keeps the part of the area that is on the image. */
export function setFraming(
  state: TableState,
  { sceneId, area }: CommandOf<"set_framing">,
): Changes {
  const { image } = findScene(state, sceneId);
  const { session } = state;
  // Another window of the GM may have just changed the scene shown.
  if (session.sceneId !== sceneId) throw notApplicable();
  if (!area) {
    const whole = { ...session };
    delete whole.framing;
    return { session: whole };
  }
  const x = Math.max(0, area.x);
  const y = Math.max(0, area.y);
  const width = Math.min(image.width, area.x + area.width) - x;
  const height = Math.min(image.height, area.y + area.height) - y;
  if (width < 1 || height < 1) {
    const params = { width: image.width, height: image.height };
    throw invalid({ code: "point_outside_image", path: ["area"], params });
  }
  // In its own place if there is one already, so that the same framing again changes nothing.
  return { session: { ...session, framing: { x, y, width, height } } };
}

function replaceOpening(
  state: TableState,
  sceneId: string,
  openingId: string,
  replace: (opening: Opening) => Opening,
): Changes {
  const scene = findScene(state, sceneId);
  const opening = findById(scene.openings, "opening", openingId);
  const replacement = replace(opening);
  const openings = scene.openings.map((other) => (other === opening ? replacement : other));
  return { scenes: [{ ...scene, openings }] };
}

/** A secret door does not open before it is revealed. */
export function setDoorState(
  state: TableState,
  { sceneId, openingId, state: doorState }: CommandOf<"set_door_state">,
): Changes {
  return replaceOpening(state, sceneId, openingId, (opening) => {
    if (opening.type !== "door") throw notApplicable();
    return { ...opening, state: doorState };
  });
}

export function revealSecretDoor(
  state: TableState,
  { sceneId, openingId }: CommandOf<"reveal_secret_door">,
): Changes {
  return replaceOpening(state, sceneId, openingId, (opening) => {
    if (opening.type !== "secret_door") throw notApplicable();
    return { ...opening, type: "door" };
  });
}
