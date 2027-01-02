import type { Creature } from "./creature.ts";
import type { Effect, EffectShape } from "./effect.ts";
import type { Exploration } from "./exploration.ts";
import type { GameState } from "./game-state.ts";
import type { Opening, Point } from "./geometry.ts";
import type { PlayersView } from "./players-view.ts";
import { decodeMask, encodeMask } from "./mask.ts";
import { playersOpenings, toPlayersWalls, type PlayersWalls } from "./players-walls.ts";
import type { Scene } from "./scene.ts";
import type { Session } from "./session.ts";
import { contributesToPartyView, type StatusMarker } from "./status-marker.ts";
import type { Token } from "./token.ts";

type TableView = Extract<PlayersView, { stage: "table" }>;
type SceneView = NonNullable<TableView["scene"]>;
type CreatureView = TableView["creatures"][number];

/** What the caller works out with the engine, as this package has no geometry. */
export interface PlayersVision {
  /**
   * The tokens that the creatures of `listWatchers` see now, not counting those in a covered cell. Naming a
   * hidden one does not show it.
   */
  readonly tokenIds: ReadonlySet<string>;
}

/**
 * The characters whose view the players' screen shows, in the current mode and turn. Each has its own token in
 * it even when it sees nothing, for example because it is blinded.
 */
export interface Watchers {
  readonly creatureIds: readonly string[];
  /** With `active_highlighted`, during the turn of a character. */
  readonly highlightedId?: string;
}

/** `scenes` is there only to find the image of the prepared one. */
type ViewedState = GameState & { scenes?: readonly Scene[] };

/**
 * The only way from the state to the players' screen. Every field is copied by name, never with a
 * spread, so that what is added to the state stays out. The same view always has the same JSON.
 *
 * `walls` spares the slowest part when it comes from the same scene geometry. Otherwise it is ignored
 * and the walls are made again, so those of another scene cannot end up in the view.
 *
 * Without `vision`, a mode with fog shows no token but those of the characters of `listWatchers`.
 */
export function toPlayersView(
  state: ViewedState,
  walls?: PlayersWalls,
  vision?: PlayersVision,
): PlayersView {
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
      preload: listPreload(state),
    };
  }
  if (session.visionMode === "frozen") return { stage: "frozen", ...settings };

  const scene = state.scene?.id === session.sceneId ? state.scene : undefined;
  if (session.sceneId !== undefined && !scene) {
    // Without the right scene nothing tells who is hidden.
    return { stage: "table", ...settings, creatures: [], initiative: [] };
  }
  const isOpen = session.visionMode === "everything";
  const visible = listVisible(state);
  const watchers = listWatchers(state);
  const isInSight = ({ id, creatureId }: Token) =>
    isOpen || watchers.creatureIds.includes(creatureId) || vision?.tokenIds.has(id) === true;
  const sceneTokens = state.tokens.filter(({ sceneId }) => sceneId === scene?.id);
  const tokens = sceneTokens.filter(
    (token) => !token.hidden && visible.has(token.creatureId) && isInSight(token),
  );
  const initiative = listOrder(state, visible);

  const withToken = new Set(tokens.map(({ creatureId }) => creatureId));
  const outOfSight = new Set(
    sceneTokens.map(({ creatureId }) => creatureId).filter((id) => !withToken.has(id)),
  );
  const shown = new Map(
    [...visible].filter(([id]) => withToken.has(id) || initiative.includes(id)),
  );
  // An effect follows its creature, so it would tell where one out of sight is.
  const followed = new Set([...visible.keys()].filter((id) => !outOfSight.has(id)));
  return {
    stage: "table",
    ...settings,
    scene: scene && viewScene(scene, toPlayersWalls(scene, walls), state, tokens, followed, shown),
    creatures: [...shown.values()].map((creature) =>
      viewCreature(creature, {
        isInSight: !outOfSight.has(creature.id),
        isWatcher: watchers.creatureIds.includes(creature.id),
        showWounded: campaign.showWounded,
      }),
    ),
    preload: listPreload(state),
    highlightedId: watchers.highlightedId,
    initiative,
    turn: viewTurn(session, new Set(initiative)),
  };
}

/**
 * The active character is that of the turn as the players see it, so that the
 * turn of a monster that they do not know changes nothing. In any other turn the whole party looks.
 */
export function listWatchers(state: GameState): Watchers {
  const { session } = state;
  const { visionMode, sceneId } = session;
  if (sceneId === undefined || visionMode === "everything" || visionMode === "frozen") {
    return { creatureIds: [] };
  }
  const visible = listVisible(state);
  const onMap = new Set(
    state.tokens
      .filter((token) => token.sceneId === sceneId && !token.hidden)
      .map(({ creatureId }) => creatureId),
  );
  const party = [...visible.values()]
    .filter(({ id, kind }) => kind === "character" && onMap.has(id))
    .map(({ id }) => id);
  const turn = viewTurn(session, new Set(listOrder(state, visible)));
  const active = party.find((id) => id === turn?.creatureId);
  if (active === undefined || visionMode === "party") return { creatureIds: party };
  if (visionMode === "active_highlighted") return { creatureIds: party, highlightedId: active };
  return { creatureIds: [active] };
}

/** Those that the GM does not hide. The players can still have never seen them. */
function listVisible({ creatures, tokens, session }: GameState): Map<string, Creature> {
  return new Map(
    creatures
      .filter((creature) => isVisible(creature, tokens, session.sceneId))
      .map((creature) => [creature.id, creature]),
  );
}

/** The turn order without the monsters that the players do not know. */
function listOrder({ session }: GameState, visible: ReadonlyMap<string, Creature>): string[] {
  const known = new Set(session.knownCreatureIds);
  return session.initiative
    .map(({ creatureId }) => creatureId)
    .filter((id) => {
      const kind = visible.get(id)?.kind;
      // With everything in sight, each visible monster has its token in the view.
      return kind === "character" || (kind === "monster" && (session.visionMode === "everything" || known.has(id))); // prettier-ignore
    });
}

/** The image behind the lowered curtain, and the one that the GM asked to prepare. Nothing while frozen. */
function listPreload({ scene, scenes, session }: ViewedState): string[] | undefined {
  const { curtain, sceneId, preparedSceneId } = session;
  if (session.visionMode === "frozen") return undefined;
  const files = new Set<string>();
  if (curtain.lowered && scene && scene.id === sceneId) files.add(scene.image.fileId);
  const prepared = scenes?.find(({ id }) => id === preparedSceneId);
  if (prepared && prepared.id !== sceneId) files.add(prepared.image.fileId);
  return files.size > 0 ? [...files] : undefined;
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

function viewCreature(
  creature: Creature,
  { isInSight, isWatcher, showWounded }: Record<"isInSight" | "isWatcher" | "showWounded", boolean>,
): CreatureView {
  const { id, name, kind, hitPoints, darkvision } = creature;
  // What happens to a monster out of sight is not known: only its name stays in the turn order.
  if (kind === "monster" && !isInSight) return { kind, id, name, markers: [] };
  const fields = {
    id,
    name,
    imageId: activeAppearance(creature)?.imageId,
    markers: creature.markers.filter(({ visibility }) => visibility === "everyone").map(viewMarker),
  };
  if (kind === "monster") {
    const wounded = showWounded ? hitPoints.current < hitPoints.max : undefined;
    return { kind, ...fields, wounded };
  }
  const sees = isWatcher && contributesToPartyView(creature.markers);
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
  { exploration, session: { framing, visionMode } }: GameState,
  tokens: readonly Token[],
  followed: ReadonlySet<string>,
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
    openings: playersOpenings(scene.openings).pieces.map(viewOpening),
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
      .filter(({ attachedCreatureId: id }) => id === undefined || followed.has(id))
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
      exploration?.sceneId === scene.id && visionMode !== "everything"
        ? viewExploration(exploration)
        : undefined,
  };
}

/** What the GM revealed looks explored, and what is covered does not. */
function viewExploration(exploration: Exploration): SceneView["exploration"] {
  const { cellSize, columns, rows, seen, revealed, covered } = exploration;
  const cells = { cellSize, columns, rows };
  if (revealed === undefined && covered === undefined) return { ...cells, explored: seen };
  const explored = decodeMask(seen);
  const added = revealed === undefined ? undefined : decodeMask(revealed);
  const removed = covered === undefined ? undefined : decodeMask(covered);
  for (const [index, byte] of explored.entries()) {
    explored[index] = (byte | (added?.[index] ?? 0)) & ~(removed?.[index] ?? 0);
  }
  return { ...cells, explored: encodeMask(explored), covered };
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
