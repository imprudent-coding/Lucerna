import { MAX_ROUNDS, type Campaign, type Scene, type Session } from "@lucerna/schema";
import type { Database } from "../database.ts";
import { selectRow, TABLES } from "./entities.ts";
import { StorageError } from "./errors.ts";

// The references inside the JSON that the foreign keys of the tables do not cover: the initiative
// of the session, the monsters that the players know, the scene prepared, the tips of the scenes and the creatures that
// effects follow.

/** Fails if one of these entities, already stored, refers to a missing scene or creature. */
export function checkReferences(
  database: Database,
  campaignId: string,
  stored: {
    campaign?: Campaign | undefined;
    session?: Session | undefined;
    scenes: readonly Scene[];
  },
): void {
  const check = (kind: "scenes" | "creatures", id: string | undefined, from: string) => {
    if (id === undefined || selectRow(database, TABLES[kind], campaignId, id)) return;
    throw new StorageError("broken_reference", `${from} refers to ${kind} ${id}, which is missing`);
  };
  for (const tip of stored.campaign?.tips ?? []) {
    if (tip.scope === "scene") check("scenes", tip.sceneId, `Tip ${tip.id}`);
  }
  for (const { creatureId } of stored.session?.initiative ?? []) {
    check("creatures", creatureId, "The initiative");
  }
  for (const id of stored.session?.knownCreatureIds ?? []) {
    check("creatures", id, "The list of the creatures seen");
  }
  check("scenes", stored.session?.preparedSceneId, "The scene to prepare");
  for (const { id, effects } of stored.scenes) {
    for (const effect of effects) {
      check("creatures", effect.attachedCreatureId, `Effect ${effect.id} of scene ${id}`);
    }
  }
}

/** What is being deleted. */
export interface Gone {
  scenes: ReadonlySet<string>;
  creatures: ReadonlySet<string>;
}

// Each of these returns the same object if nothing in it refers to what is deleted.

export function removeFromCampaign(campaign: Campaign, { scenes }: Gone): Campaign {
  const tips = campaign.tips.filter((tip) => tip.scope !== "scene" || !scenes.has(tip.sceneId));
  return tips.length === campaign.tips.length ? campaign : { ...campaign, tips };
}

/**
 * An effect that follows a deleted creature goes with it. Detached instead, the effect of a hidden
 * creature would appear on the players' screen.
 */
export function removeFromScene(scene: Scene, { creatures }: Gone): Scene {
  const effects = scene.effects.filter(
    ({ attachedCreatureId: id }) => id === undefined || !creatures.has(id),
  );
  return effects.length === scene.effects.length ? scene : { ...scene, effects };
}

export function removeFromSession(session: Session, { scenes, creatures }: Gone): Session {
  const initiative = session.initiative.filter(({ creatureId }) => !creatures.has(creatureId));
  const sceneIsGone = session.sceneId !== undefined && scenes.has(session.sceneId);
  const preparedIsGone =
    session.preparedSceneId !== undefined && scenes.has(session.preparedSceneId);
  const known = session.knownCreatureIds.filter((id) => !creatures.has(id));
  const isSame =
    !sceneIsGone &&
    !preparedIsGone &&
    initiative.length === session.initiative.length &&
    known.length === session.knownCreatureIds.length;
  if (isSame) return session;
  return {
    ...session,
    sceneId: sceneIsGone ? undefined : session.sceneId,
    preparedSceneId: preparedIsGone ? undefined : session.preparedSceneId,
    knownCreatureIds: sceneIsGone ? [] : known,
    initiative,
    turn: turnWithout(session, creatures),
  };
}

/** The turn of a deleted creature passes to the next one in the order. */
function turnWithout({ turn, initiative }: Session, gone: ReadonlySet<string>): Session["turn"] {
  if (!turn || !gone.has(turn.creatureId)) return turn;
  const remains = ({ creatureId }: { creatureId: string }) => !gone.has(creatureId);
  const current = initiative.findIndex(({ creatureId }) => creatureId === turn.creatureId);
  const next = initiative.slice(current).find(remains);
  if (next) return { round: turn.round, creatureId: next.creatureId };
  const first = initiative.find(remains);
  return first && { round: Math.min(turn.round + 1, MAX_ROUNDS), creatureId: first.creatureId };
}
