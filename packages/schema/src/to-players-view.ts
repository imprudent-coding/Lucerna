import type { Creature } from "./creature.ts";
import type { Effect, EffectShape } from "./effect.ts";
import type { GameState } from "./game-state.ts";
import type { Opening, Point } from "./geometry.ts";
import type { PlayersView } from "./players-view.ts";
import { playersOpenings, toPlayersWalls, type PlayersWalls } from "./players-walls.ts";
import type { Scene } from "./scene.ts";
import type { Session } from "./session.ts";
import { contributesToPartyView, type StatusMarker } from "./status-marker.ts";
import type { Token } from "./token.ts";

type TableView = Extract<PlayersView, { stage: "table" }>;
type SceneView = NonNullable<TableView["scene"]>;
type CreatureView = TableView["creatures"][number];

/**
 * The only way from the state to the players' screen. Every field is copied by name, never with a
 * spread, so that what is added to the state stays out. The same view always has the same JSON.
 *
 * `walls` spares the slowest part when it comes from the same scene geometry. Otherwise it is ignored
 * and the walls are made again, so those of another scene cannot end up in the view.
 */
export function toPlayersView(state: GameState, walls?: PlayersWalls): PlayersView {
  const { campaign, session } = state;
  const settings = {
    visionMode: session.visionMode,
    language: session.playersScreenLanguage,
    distanceUnit: campaign.distanceUnit,
  };
  if (session.curtain.lowered) {
    return {
      stage: "curtain",
      ...settings,
      tips: listTips(state),
      imageId: session.curtain.imageId,
    };
  }
  if (session.visionMode === "frozen") return { stage: "frozen", ...settings };

  const scene = state.scene?.id === session.sceneId ? state.scene : undefined;
  if (session.sceneId !== undefined && !scene) {
    // Without the right scene nothing tells who is hidden.
    return { stage: "table", ...settings, creatures: [], initiative: [] };
  }
  const sceneTokens = state.tokens.filter(({ sceneId }) => sceneId === scene?.id);
  const visible = new Map(
    state.creatures
      .filter((creature) => isVisible(creature, state.tokens, scene?.id))
      .map((creature) => [creature.id, creature]),
  );
  const tokens = sceneTokens.filter(({ hidden, creatureId }) => !hidden && visible.has(creatureId));
  const initiative = session.initiative
    .map(({ creatureId }) => creatureId)
    .filter((id) => visible.has(id));

  const withToken = new Set(tokens.map(({ creatureId }) => creatureId));
  const shown = new Map(
    [...visible].filter(([id]) => withToken.has(id) || initiative.includes(id)),
  );
  return {
    stage: "table",
    ...settings,
    scene: scene && viewScene(scene, toPlayersWalls(scene, walls), state, tokens, visible, shown),
    creatures: [...shown.values()].map((creature) =>
      viewCreature(creature, withToken.has(creature.id), campaign.showWounded),
    ),
    initiative,
    turn: viewTurn(session, new Set(initiative)),
  };
}

/**
 * A creature is visible if one of its tokens on the scene is. Without tokens there, a monster is
 * hidden, as the GM may be about to place an ambush, and so is a character hidden on another scene.
 */
function isVisible({ id, kind }: Creature, tokens: readonly Token[], scene?: string): boolean {
  const own = tokens.filter(({ creatureId }) => creatureId === id);
  const here = own.filter(({ sceneId }) => sceneId === scene);
  if (here.length > 0) return here.some(({ hidden }) => !hidden);
  return kind === "character" && own.every(({ hidden }) => !hidden);
}

function listTips({ campaign, otherGeneralTips, session }: GameState): string[] {
  const general = otherGeneralTips.filter(({ scope }) => scope === "general");
  const own = campaign.tips.filter(
    (tip) => tip.scope !== "scene" || tip.sceneId === session.sceneId,
  );
  return [...general, ...own].map(({ text }) => text);
}

/**
 * While a hidden creature acts, the turn stays with the visible one before it, so that nothing tells
 * that someone else is acting.
 */
function viewTurn({ turn, initiative }: Session, visible: ReadonlySet<string>): TableView["turn"] {
  const current = initiative.findIndex(({ creatureId }) => creatureId === turn?.creatureId);
  if (!turn || current < 0) return undefined;
  const isVisible = ({ creatureId }: { creatureId: string }) => visible.has(creatureId);
  const before = initiative.slice(0, current + 1).findLast(isVisible);
  if (before) return { creatureId: before.creatureId, round: turn.round };
  // In the first round nobody visible has acted yet: for the players combat has not started.
  if (turn.round === 1) return undefined;
  // Going back past the top of the order leads to the round before.
  const last = initiative.findLast(isVisible);
  return last && { creatureId: last.creatureId, round: turn.round - 1 };
}

function viewCreature(creature: Creature, hasToken: boolean, showWounded: boolean): CreatureView {
  const { id, name, kind, hitPoints, darkvision } = creature;
  const fields = {
    id,
    name,
    // The schema guarantees that the active appearance exists; an empty id would be refused.
    imageId: activeAppearance(creature)?.imageId ?? "",
    markers: creature.markers.filter(({ visibility }) => visibility === "everyone").map(viewMarker),
  };
  if (kind === "monster") {
    const wounded = showWounded ? hitPoints.current < hitPoints.max : undefined;
    return { kind, ...fields, wounded };
  }
  const sees = hasToken && contributesToPartyView(creature.markers);
  return { kind, ...fields, sight: sees ? { darkvision } : undefined };
}

function activeAppearance({ appearances, activeAppearanceId }: Creature) {
  return appearances.find(({ id }) => id === activeAppearanceId);
}

function viewMarker(marker: StatusMarker): CreatureView["markers"][number] {
  switch (marker.type) {
    case "condition":
      return { type: marker.type, condition: marker.condition };
    case "exhaustion":
      return { type: marker.type, level: marker.level };
    case "custom":
      return { type: marker.type, name: marker.name, color: marker.color };
    default:
      return { type: marker.type };
  }
}

function viewScene(
  scene: Scene,
  walls: PlayersWalls,
  { exploration, session: { framing } }: GameState,
  tokens: readonly Token[],
  visible: ReadonlyMap<string, Creature>,
  shown: ReadonlyMap<string, Creature>,
): SceneView {
  const { image, grid } = scene;
  return {
    image: { fileId: image.fileId, width: image.width, height: image.height },
    grid: { size: grid.size, offsetX: grid.offsetX, offsetY: grid.offsetY },
    framing: framing && {
      x: framing.x,
      y: framing.y,
      width: framing.width,
      height: framing.height,
    },
    ambientLight: scene.ambientLight,
    walls: walls.pieces.map(([from, to], index) => ({
      id: `wall-${index}`,
      points: [viewPoint(from), viewPoint(to)],
    })),
    openings: playersOpenings(scene.openings).map(viewOpening),
    lights: scene.lights.map(({ position, bright, dim, color }, index) => ({
      id: `light-${index}`,
      position: viewPoint(position),
      bright,
      dim,
      color,
    })),
    zones: scene.zones.map(({ type, polygon }, index) => ({
      id: `zone-${index}`,
      type,
      polygon: polygon.map(viewPoint),
    })),
    effects: scene.effects
      .filter(({ attachedCreatureId: id }) => id === undefined || visible.has(id))
      .map((effect) => viewEffect(effect, shown)),
    tokens: tokens.map(({ id, creatureId, position, size }) => {
      const creature = shown.get(creatureId);
      return {
        id,
        creatureId,
        position: viewPoint(position),
        size: (creature && activeAppearance(creature)?.size) ?? size,
      };
    }),
    exploration:
      exploration?.sceneId === scene.id
        ? {
            cellSize: exploration.cellSize,
            columns: exploration.columns,
            rows: exploration.rows,
            seen: exploration.seen,
          }
        : undefined,
  };
}

function viewPoint([x, y]: Point): Point {
  return [x, y];
}

function viewOpening(
  opening: Exclude<Opening, { type: "secret_door" }>,
  index: number,
): SceneView["openings"][number] {
  const fields = {
    id: `opening-${index}`,
    from: viewPoint(opening.from),
    to: viewPoint(opening.to),
  };
  return opening.type === "door"
    ? { ...fields, type: opening.type, state: opening.state }
    : { ...fields, type: opening.type };
}

function viewEffect(
  effect: Effect,
  shown: ReadonlyMap<string, Creature>,
): SceneView["effects"][number] {
  const { attachedCreatureId } = effect;
  const fields = {
    id: effect.id,
    position: viewPoint(effect.position),
    shape: viewShape(effect.shape),
    attachedCreatureId:
      attachedCreatureId !== undefined && shown.has(attachedCreatureId)
        ? attachedCreatureId
        : undefined,
  };
  switch (effect.type) {
    case "area":
      return { ...fields, type: effect.type, color: effect.color };
    case "animation": {
      const { source } = effect;
      return {
        ...fields,
        type: effect.type,
        source:
          source.type === "video"
            ? { type: source.type, fileId: source.fileId }
            : { type: source.type, name: source.name },
      };
    }
    case "light":
      return { ...fields, type: effect.type, dim: effect.dim, color: effect.color };
    case "visibility":
      return { ...fields, type: effect.type, sight: effect.sight };
  }
}

function viewShape(shape: EffectShape): SceneView["effects"][number]["shape"] {
  switch (shape.type) {
    case "cone":
      return { type: shape.type, length: shape.length, direction: shape.direction };
    case "circle":
      return { type: shape.type, radius: shape.radius };
    case "line":
      return {
        type: shape.type,
        length: shape.length,
        width: shape.width,
        direction: shape.direction,
      };
    case "cube":
      return { type: shape.type, side: shape.side };
  }
}
