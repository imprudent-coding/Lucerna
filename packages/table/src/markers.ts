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
import type { CommandOf, Notices } from "./handlers.ts";
import { notFound } from "./refusal.ts";

type Markers = readonly StatusMarker[];
type MarkerRef = Extract<Command, { type: "remove_marker" }>["marker"];
type Down = Extract<StatusMarker, { type: "down" }>;
type Dying = Down | Extract<StatusMarker, { type: "stable" }>;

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

type Visibility = StatusMarker["visibility"];

/** What follows from a state that only the GM sees is for the GM only too. */
const seenWith = (causes: Markers): Visibility =>
  causes.some(({ visibility }) => visibility === "gm_only") ? "gm_only" : "everyone";

/** Of what happens now at 0 hit points: as visible as its vital state, which the GM may have shown or hidden. */
export const visibilityAtZero = (markers: Markers): Visibility =>
  markers.find(isVital)?.visibility ?? seenWith(markers.filter(({ fromFall }) => fromFall));

export const kill = (markers: Markers, visibility: Visibility): StatusMarker[] =>
  put(withoutFall(markers), { type: "dead", visibility });

const fallen = (visibility: Visibility): StatusMarker => ({
  type: "condition",
  condition: "unconscious",
  visibility,
  fromFall: true,
});

/** A creature that was not at 0 hit points also falls unconscious and prone. */
export function knockDown(markers: Markers, marker: Dying): StatusMarker[] {
  const changed = put(markers, marker);
  if (findDying(markers)) return changed;
  const { visibility } = marker;
  const prone: StatusMarker = { type: "condition", condition: "prone", visibility };
  return [fallen(visibility), prone].reduce(
    (all, added) =>
      all.some((marker) => slotOf(marker) === slotOf(added)) ? all : put(all, added),
    changed,
  );
}

/** Three failures kill, and three successes make stable. */
export function withDeathSaves(markers: Markers, marker: Down): StatusMarker[] {
  const { deathSaves, visibility } = marker;
  if (deathSaves.failures >= MAX_DEATH_SAVES) return kill(markers, visibility);
  if (deathSaves.successes >= MAX_DEATH_SAVES) {
    return knockDown(markers, { type: "stable", visibility });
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
        given.roundsLeft !== undefined && given.countsAt !== "start" && isItsTurn
          ? { ...given, addedInTurn: true }
          : given;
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
  const { visibility } = marker;
  switch (marker.type) {
    case "down":
    case "stable": {
      if (isDead(markers) && isExhaustedToDeath(markers)) return creature;
      // The state lasts as long as the 0 hit points, so it has no duration.
      const after =
        marker.type === "stable"
          ? knockDown(markers, { type: "stable", visibility })
          : withDeathSaves(markers, {
              type: "down",
              visibility,
              deathSaves: marker.deathSaves,
            });
      return { ...creature, hitPoints: { ...hitPoints, current: 0 }, markers: after };
    }
    case "dead":
      return { ...creature, markers: kill(markers, visibility) };
    case "exhaustion": {
      const after = put(markers, marker);
      if (!isExhaustedToDeath(after) || isDead(after)) return { ...creature, markers: after };
      const seen = visibility === "gm_only" ? visibility : visibilityAtZero(markers);
      return { ...creature, markers: kill(after, seen) };
    }
    default: {
      // Healing still wakes up who fell.
      const isFallen = markers.some((other) => other.fromFall && slotOf(other) === slotOf(marker));
      return { ...creature, markers: put(markers, isFallen ? fallen(visibility) : marker) };
    }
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

/** Whether this moment of a turn of this creature is the one that counts, or counted. */
type IsIt = (creatureId: string, at: "start" | "end") => boolean;
const isCounting = ({ roundsLeft, turnOf, countsAt }: StatusMarker, holder: string, isIt: IsIt) =>
  roundsLeft !== undefined && isIt(turnOf ?? holder, countsAt ?? "end");

/** The same object for a creature that keeps its markers. */
function changeMarkers(
  creature: Creature,
  isIt: (marker: StatusMarker) => boolean,
  change: (marker: StatusMarker) => StatusMarker[],
): Creature {
  const { markers } = creature;
  if (!markers.some(isIt)) return creature;
  return {
    ...creature,
    markers: markers.flatMap((marker) => (isIt(marker) ? change(marker) : marker)),
  };
}

/** One less for each marker that counts one of these moments. None goes away yet. */
export const countDown = (creatures: readonly Creature[], isNow: IsIt): Creature[] =>
  creatures.map((creature) =>
    changeMarkers(
      creature,
      (marker) => isCounting(marker, creature.id, isNow),
      (marker) => {
        if (marker.addedInTurn) return [withoutTurn(marker)];
        return [{ ...marker, roundsLeft: Math.max(0, (marker.roundsLeft ?? 0) - 1) }];
      },
    ),
  );

/** Takes away the markers whose time is over. */
export function expire(creatures: readonly Creature[]): {
  creatures: Creature[];
  expired: Notices["expired"];
} {
  const expired: Notices["expired"] = [];
  return {
    creatures: creatures.map((creature) =>
      changeMarkers(
        creature,
        ({ roundsLeft }) => roundsLeft === 0,
        (marker) => {
          expired.push({ creatureId: creature.id, marker });
          const dying = findDying(creature.markers);
          // At 0 hit points it stays unconscious, whatever else made it so.
          return dying && isCondition(marker, "unconscious") ? [fallen(seenWith([marker, dying]))] : []; // prettier-ignore
        },
      ),
    ),
    expired,
  };
}

/** So that the next of these moments does not count. */
export const skipNext = (creatures: readonly Creature[], hasCounted: IsIt): Creature[] =>
  creatures.map((creature) =>
    changeMarkers(
      creature,
      (marker) => isCounting(marker, creature.id, hasCounted),
      (marker) => [{ ...marker, addedInTurn: true }],
    ),
  );

function withoutTurn(marker: StatusMarker): StatusMarker {
  const copy = { ...marker };
  delete copy.addedInTurn;
  return copy;
}

/** So that the next moment of these turns counts. */
export const countNext = (creatures: readonly Creature[], isIt: IsIt): Creature[] =>
  creatures.map((creature) =>
    changeMarkers(
      creature,
      (marker) => marker.addedInTurn === true && isCounting(marker, creature.id, isIt),
      (marker) => [withoutTurn(marker)],
    ),
  );
