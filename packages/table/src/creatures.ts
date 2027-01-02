import {
  MAX_ROUNDS,
  type Appearance,
  type AppearanceOwner,
  type Changes,
  type Creature,
  type HitPoints,
  type MonsterTemplate,
  type Session,
  type TableState,
  type Token,
} from "@lucerna/schema";
import { findImage, idMaker, type CommandContext } from "./context.ts";
import type { CommandOf } from "./handlers.ts";
import { nameOfCopy, nextNames } from "./names.ts";
import { findById, findInCampaign } from "./refusal.ts";
import { resizeToken, withAppearances } from "./tokens.ts";

export const findCreature = (state: TableState, id: string) =>
  findInCampaign(state, state.creatures, "creature", id);
const findTemplate = (state: TableState, id: string) =>
  findInCampaign(state, state.monsterTemplates, "monster_template", id);

const namesOf = (items: readonly { name: string }[]) => items.map(({ name }) => name);
const unhurt = (max: number): HitPoints => ({ current: max, max, temporary: 0 });

/** The fields that a new creature and a new template have in common. */
function newFields(
  state: TableState,
  command: CommandOf<"create_creature"> | CommandOf<"create_monster_template">,
  context: CommandContext,
) {
  const newId = idMaker(state, context);
  const id = newId();
  const appearances: Appearance[] = command.appearances.map((appearance) => {
    if (appearance.imageId !== undefined) findImage(context, appearance.imageId);
    return { id: newId(), ...appearance };
  });
  return {
    id,
    campaignId: state.campaign.id,
    name: command.name,
    gmNotes: command.gmNotes,
    armorClass: command.armorClass,
    speed: command.speed,
    darkvision: command.darkvision,
    size: command.size,
    initiativeBonus: command.initiativeBonus,
    quickCards: [],
    appearances,
    // The schema of the command wants at least one.
    defaultAppearanceId: appearances[0]?.id ?? "",
  };
}

export function createCreature(
  state: TableState,
  command: CommandOf<"create_creature">,
  context: CommandContext,
): Changes {
  const fields = newFields(state, command, context);
  const creature: Creature = {
    ...fields,
    kind: command.kind,
    hitPoints: unhurt(command.maxHitPoints),
    markers: [],
    activeAppearanceId: fields.defaultAppearanceId,
  };
  return { creatures: [creature] };
}

export function createTemplate(
  state: TableState,
  command: CommandOf<"create_monster_template">,
  context: CommandContext,
): Changes {
  const fields = newFields(state, command, context);
  return { monsterTemplates: [{ ...fields, maxHitPoints: command.maxHitPoints }] };
}

/** A new size goes to its tokens too, except those that the GM has given another one. */
export function editCreature(
  state: TableState,
  { creatureId, changes }: CommandOf<"edit_creature">,
): Changes {
  const creature = findCreature(state, creatureId);
  const { maxHitPoints, ...fields } = changes;
  checkDefaultAppearance(creature, fields.defaultAppearanceId);
  const hitPoints =
    maxHitPoints === undefined ? creature.hitPoints : withMaximum(creature.hitPoints, maxHitPoints);
  const { size = creature.size } = fields;
  const resized =
    size === creature.size
      ? []
      : state.tokens.filter(
          (token) => token.creatureId === creatureId && token.size === creature.size,
        );
  const sceneOf = ({ sceneId }: Token) => state.scenes.find(({ id }) => id === sceneId);
  return {
    creatures: [{ ...creature, ...fields, hitPoints }],
    ...(resized.length > 0 && {
      tokens: resized.map((token) => resizeToken(token, size, creature, sceneOf(token))),
    }),
  };
}

/** An unhurt creature stays unhurt: correcting its maximum must not show it as wounded. */
function withMaximum(hitPoints: HitPoints, max: number): HitPoints {
  const { current } = hitPoints;
  return { ...hitPoints, max, current: current === hitPoints.max ? max : Math.min(current, max) };
}

export function editTemplate(
  state: TableState,
  { templateId, changes }: CommandOf<"edit_monster_template">,
): Changes {
  const template = findTemplate(state, templateId);
  checkDefaultAppearance(template, changes.defaultAppearanceId);
  return { monsterTemplates: [{ ...template, ...changes }] };
}

function checkDefaultAppearance(owner: { appearances: Appearance[] }, id: string | undefined) {
  if (id !== undefined) findById(owner.appearances, "appearance", id);
}

export function duplicateCreature(state: TableState, id: string, context: CommandContext): Changes {
  const creature = findCreature(state, id);
  const copy: Creature = {
    ...creature,
    id: idMaker(state, context)(),
    name: nameOfCopy(creature.name, namesOf(state.creatures)),
    hitPoints: unhurt(creature.hitPoints.max),
    markers: [],
  };
  return { creatures: [copy] };
}

export function duplicateTemplate(state: TableState, id: string, context: CommandContext): Changes {
  const template = findTemplate(state, id);
  const name = nameOfCopy(template.name, namesOf(state.monsterTemplates));
  return { monsterTemplates: [{ ...template, id: idMaker(state, context)(), name }] };
}

const withoutCreature = (session: Session, creatureId: string): Session => ({
  ...withoutCombatant(session, creatureId),
  knownCreatureIds: session.knownCreatureIds.filter((id) => id !== creatureId),
});

/**
 * Without a creature, as note 0012 says: its turn passes to the next one in the order, in the next
 * round if it was the last.
 */
function withoutCombatant(session: Session, creatureId: string): Session {
  const index = session.initiative.findIndex((combatant) => combatant.creatureId === creatureId);
  if (index < 0) return session;
  const initiative = session.initiative.toSpliced(index, 1);
  const { turn, ...rest } = session;
  if (!turn || turn.creatureId !== creatureId) return { ...session, initiative };
  const next = initiative[index];
  if (next) {
    return { ...rest, initiative, turn: { round: turn.round, creatureId: next.creatureId } };
  }
  const [first] = initiative;
  if (!first) return { ...rest, initiative };
  const round = Math.min(turn.round + 1, MAX_ROUNDS);
  return { ...rest, initiative, turn: { round, creatureId: first.creatureId } };
}

/** With its tokens, its place in the initiative and the effects that follow it. */
export function deleteCreature(state: TableState, id: string): Changes {
  findCreature(state, id);
  return {
    session: withoutCreature(state.session, id),
    // Detached instead, the effect of a hidden creature would appear to the players.
    scenes: state.scenes
      .filter(({ effects }) => effects.some((effect) => effect.attachedCreatureId === id))
      .map((scene) => ({
        ...scene,
        effects: scene.effects.filter((effect) => effect.attachedCreatureId !== id),
      })),
    deleted: {
      creatures: [id],
      tokens: state.tokens.filter(({ creatureId }) => creatureId === id).map((token) => token.id),
    },
  };
}

export function deleteTemplate(state: TableState, id: string): Changes {
  findTemplate(state, id);
  return { deleted: { monsterTemplates: [id] } };
}

export function createFromTemplate(
  state: TableState,
  { templateId, count }: CommandOf<"create_monsters_from_template">,
  context: CommandContext,
): Changes {
  const template = findTemplate(state, templateId);
  const { maxHitPoints, ...fields } = template;
  const newId = idMaker(state, context);
  const names = nextNames(template.name, namesOf(state.creatures), count);
  return {
    creatures: names.map((name) => ({
      ...fields,
      id: newId(),
      name,
      kind: "monster",
      templateId,
      hitPoints: unhurt(maxHitPoints),
      markers: [],
      activeAppearanceId: template.defaultAppearanceId,
    })),
  };
}

type Appearances = Pick<MonsterTemplate, "appearances" | "defaultAppearanceId">;

/** Changes the appearances of a creature or of a template. */
function changeAppearances(
  state: TableState,
  owner: AppearanceOwner,
  change: (current: Appearances) => Appearances,
): Changes {
  if (owner.kind === "monster_template") {
    const template = findTemplate(state, owner.id);
    return { monsterTemplates: [{ ...template, ...change(template) }] };
  }
  const creature = findCreature(state, owner.id);
  const changed = change(creature);
  const { activeAppearanceId } = creature;
  const stays = changed.appearances.some(({ id }) => id === activeAppearanceId);
  return withAppearances(state, creature, {
    ...creature,
    appearances: changed.appearances,
    defaultAppearanceId: changed.defaultAppearanceId,
    activeAppearanceId: stays ? activeAppearanceId : changed.defaultAppearanceId,
  });
}

export function addAppearance(
  state: TableState,
  { owner, appearance }: CommandOf<"add_appearance">,
  context: CommandContext,
): Changes {
  return changeAppearances(state, owner, ({ appearances, defaultAppearanceId }) => {
    if (appearance.imageId !== undefined) findImage(context, appearance.imageId);
    const taken = new Set(appearances.map(({ id }) => id));
    const newId = idMaker(state, context);
    let id = newId();
    while (taken.has(id)) id = newId();
    return { appearances: [...appearances, { id, ...appearance }], defaultAppearanceId };
  });
}

export function editAppearance(
  state: TableState,
  { owner, appearanceId, changes }: CommandOf<"edit_appearance">,
  context: CommandContext,
): Changes {
  return changeAppearances(state, owner, ({ appearances, defaultAppearanceId }) => {
    const {
      size: oldSize,
      imageId: oldImageId,
      ...old
    } = findById(appearances, "appearance", appearanceId);
    const { size = oldSize, imageId = oldImageId, ...fields } = changes;
    if (changes.imageId != null) findImage(context, changes.imageId);
    const edited: Appearance = {
      ...old,
      ...fields,
      ...(imageId == null ? {} : { imageId }),
      ...(size == null ? {} : { size }),
    };
    return {
      appearances: appearances.map((other) => (other.id === appearanceId ? edited : other)),
      defaultAppearanceId,
    };
  });
}

/** The default takes the place of an active one, and the first that remains that of a default. */
export function removeAppearance(
  state: TableState,
  { owner, appearanceId }: CommandOf<"remove_appearance">,
): Changes {
  return changeAppearances(state, owner, ({ appearances, defaultAppearanceId }) => {
    findById(appearances, "appearance", appearanceId);
    const remaining = appearances.filter(({ id }) => id !== appearanceId);
    const isDefault = defaultAppearanceId === appearanceId;
    return {
      appearances: remaining,
      // Without any left, the schema refuses the result.
      defaultAppearanceId: (isDefault && remaining[0]?.id) || defaultAppearanceId,
    };
  });
}

export function setActiveAppearance(
  state: TableState,
  { creatureId, appearanceId }: CommandOf<"set_active_appearance">,
): Changes {
  const creature = findCreature(state, creatureId);
  findById(creature.appearances, "appearance", appearanceId);
  return withAppearances(state, creature, { ...creature, activeAppearanceId: appearanceId });
}
