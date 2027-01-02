import {
  isIncapacitated,
  MAX_DEATH_SAVES,
  MAX_EXHAUSTION,
  type Changes,
  type Command,
  type Creature,
  type StatusMarker,
  type TableState,
} from "@lucerna/schema";
import { idMaker, type CommandContext } from "./context.ts";
import { findCreature } from "./creatures.ts";
import type { CommandOf } from "./handlers.ts";
import { notFound } from "./refusal.ts";

type Markers = readonly StatusMarker[];
type MarkerRef = Extract<Command, { type: "remove_marker" }>["marker"];
type Down = Extract<StatusMarker, { type: "down" }>;
type Dying = Down | Extract<StatusMarker, { type: "stable" }>;

const visibility = "everyone";

const isVital = ({ type }: MarkerRef) => type === "down" || type === "stable" || type === "dead";
const isCondition = (marker: StatusMarker, condition: string) =>
  marker.type === "condition" && marker.condition === condition;

export const isDead = (markers: Markers) => markers.some(({ type }) => type === "dead");
/** At 0 hit points and not dead, as characters are. */
export const findDying = (markers: Markers) =>
  markers.find((marker): marker is Dying => marker.type === "down" || marker.type === "stable");
const isExhaustedToDeath = (markers: Markers) =>
  markers.some((marker) => marker.type === "exhaustion" && marker.level >= MAX_EXHAUSTION);

/** Two markers with the same one replace each other. */
function slotOf(marker: MarkerRef): string {
  if (marker.type === "condition") return marker.condition;
  if (marker.type === "custom") return `custom ${marker.id}`;
  return isVital(marker) ? "vital_state" : marker.type;
}

/** In place of the one that it replaces. Who can no longer act loses its concentration. */
function put(markers: Markers, marker: StatusMarker): StatusMarker[] {
  const loses = isVital(marker) || isIncapacitated([marker]);
  const kept = markers.filter(({ type }) => !loses || type !== "concentration");
  const index = kept.findIndex((other) => slotOf(other) === slotOf(marker));
  return index < 0 ? [...kept, marker] : kept.with(index, marker);
}

const withoutFall = (markers: Markers) => markers.filter(({ fromFall }) => !fromFall);

export function kill(markers: Markers, seenBy = visibility as StatusMarker["visibility"]) {
  return put(withoutFall(markers), { type: "dead", visibility: seenBy });
}

const FALLEN: StatusMarker = {
  type: "condition",
  condition: "unconscious",
  visibility,
  fromFall: true,
};

/** A creature that was not at 0 hit points also falls unconscious and prone. */
export function knockDown(markers: Markers, marker: Dying): StatusMarker[] {
  const changed = put(markers, marker);
  if (findDying(markers)) return changed;
  const prone: StatusMarker = { type: "condition", condition: "prone", visibility };
  return [FALLEN, prone].reduce(
    (all, added) =>
      all.some((marker) => slotOf(marker) === slotOf(added)) ? all : put(all, added),
    changed,
  );
}

/** Three failures kill, and three successes make stable. */
export function withDeathSaves(markers: Markers, marker: Down): StatusMarker[] {
  const { deathSaves, visibility: seenBy } = marker;
  if (deathSaves.failures >= MAX_DEATH_SAVES) return kill(markers, seenBy);
  if (deathSaves.successes >= MAX_DEATH_SAVES) {
    return knockDown(markers, { type: "stable", visibility: seenBy });
  }
  return knockDown(markers, marker);
}

/** With hit points again. Still prone, and unconscious if it was so for another reason. */
export const wakeUp = (markers: Markers): StatusMarker[] =>
  withoutFall(markers).filter((marker) => !isVital(marker));

/** The GM gave it hit points: only six levels of exhaustion keep it dead. */
export const bringBack = (markers: Markers): StatusMarker[] =>
  isDead(markers) && isExhaustedToDeath(markers) ? [...markers] : wakeUp(markers);

/** One level less, as after a long rest. */
export const withoutOneLevel = (markers: Markers): StatusMarker[] =>
  markers.flatMap((marker) => {
    if (marker.type !== "exhaustion") return marker;
    return marker.level > 1 ? { ...marker, level: marker.level - 1 } : [];
  });

export function addMarker(
  state: TableState,
  { creatureIds, marker }: CommandOf<"add_marker">,
  context: CommandContext,
): Changes {
  const given = withId(state, marker, context);
  const { turn } = state.session;
  return {
    creatures: creatureIds.map((id) => {
      const creature = findCreature(state, id);
      const isItsTurn = turn?.creatureId === (given.turnOf ?? id);
      const added: StatusMarker =
        given.roundsLeft !== undefined && isItsTurn ? { ...given, addedInTurn: true } : given;
      return withMarker(creature, added);
    }),
  };
}

/** A new custom marker is the same one on all the creatures, so that one command removes it from all. */
function withId(
  { creatures, ...state }: TableState,
  marker: CommandOf<"add_marker">["marker"],
  context: CommandContext,
): StatusMarker {
  if (marker.type !== "custom") return marker;
  const used = new Set(
    creatures.flatMap(({ markers }) => markers.flatMap((other) => (other.type === "custom" ? other.id : []))), // prettier-ignore
  );
  if (marker.id !== undefined) {
    if (!used.has(marker.id)) throw notFound("marker", marker.id);
    return { ...marker, id: marker.id };
  }
  const newId = idMaker({ ...state, creatures }, context);
  let id = newId();
  while (used.has(id)) id = newId();
  return { ...marker, id };
}

function withMarker(creature: Creature, marker: StatusMarker): Creature {
  const { markers, hitPoints } = creature;
  // Who is down or stable has no hit points. Who is dead can have some.
  const fallen = { ...hitPoints, current: 0 };
  switch (marker.type) {
    case "down":
      return { ...creature, hitPoints: fallen, markers: withDeathSaves(markers, marker) };
    case "stable":
      return { ...creature, hitPoints: fallen, markers: knockDown(markers, marker) };
    case "dead":
      return { ...creature, markers: put(withoutFall(markers), marker) };
    case "exhaustion": {
      const after = put(markers, marker);
      return { ...creature, markers: isExhaustedToDeath(after) && !isDead(after) ? kill(after) : after }; // prettier-ignore
    }
    default:
      return { ...creature, markers: put(markers, marker) };
  }
}

/** Only that one. Who does not have it stays as it is, so that a second click is not an error. */
export function removeMarker(
  state: TableState,
  { creatureIds, marker }: CommandOf<"remove_marker">,
): Changes {
  const isIt = (other: StatusMarker) =>
    other.type === marker.type && slotOf(other) === slotOf(marker);
  return {
    creatures: creatureIds.map((id) => {
      const creature = findCreature(state, id);
      return { ...creature, markers: creature.markers.filter((other) => !isIt(other)) };
    }),
  };
}

export interface Expired {
  creatureId: string;
  marker: StatusMarker;
}

type IsIt = (creatureId: string) => boolean;
const isCounting = ({ roundsLeft, turnOf }: StatusMarker, holder: string, isIt: IsIt) =>
  roundsLeft !== undefined && isIt(turnOf ?? holder);

/** The same object for a creature that keeps its markers. */
function changeMarkers(
  creature: Creature,
  isIt: IsIt,
  change: (marker: StatusMarker) => StatusMarker[],
): Creature {
  const { id, markers } = creature;
  if (!markers.some((marker) => isCounting(marker, id, isIt))) return creature;
  return {
    ...creature,
    markers: markers.flatMap((marker) => (isCounting(marker, id, isIt) ? change(marker) : marker)),
  };
}

/** The markers after the end of the turn of these creatures. */
export function countDown(
  creatures: readonly Creature[],
  hasEnded: IsIt,
): { creatures: Creature[]; expired: Expired[] } {
  const expired: Expired[] = [];
  return {
    creatures: creatures.map((creature) =>
      changeMarkers(creature, hasEnded, (marker) => {
        const { addedInTurn, ...counted } = marker;
        if (addedInTurn) return [counted];
        const roundsLeft = (marker.roundsLeft ?? 0) - 1;
        if (roundsLeft > 0) return [{ ...counted, roundsLeft }];
        expired.push({ creatureId: creature.id, marker });
        // At 0 hit points it stays unconscious, whatever else made it so.
        const isFallen = isCondition(marker, "unconscious") && findDying(creature.markers);
        return isFallen ? [FALLEN] : [];
      }),
    ),
    expired,
  };
}

/** So that the next end of their turn does not count. */
export const skipNextEnd = (creatures: readonly Creature[], isIt: IsIt): Creature[] =>
  creatures.map((creature) =>
    changeMarkers(creature, isIt, (marker) => [{ ...marker, addedInTurn: true }]),
  );

function withoutTurn(marker: StatusMarker): StatusMarker {
  const copy = { ...marker };
  delete copy.addedInTurn;
  return copy;
}

/** No turn is going on any more. */
export const forgetTurns = (creatures: readonly Creature[]): Creature[] =>
  creatures.map((creature) =>
    creature.markers.some(({ addedInTurn }) => addedInTurn)
      ? { ...creature, markers: creature.markers.map(withoutTurn) }
      : creature,
  );
