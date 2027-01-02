import type { Creature, MonsterTemplate, TableState } from "@lucerna/schema";
import type { CommandInput } from "../../backend/backend.ts";

/** Who has appearances. */
export type Owner =
  | { readonly kind: "creature"; readonly entity: Creature }
  | { readonly kind: "monster_template"; readonly entity: MonsterTemplate };

/** In squares. */
export const SIZES = {
  tiny: 0.5,
  small: 1,
  large: 2,
  huge: 3,
  gargantuan: 4,
} as const;

/** What a creature has if nothing else is said. */
export const USUAL_SIZE = SIZES.small;

const refOf = ({ kind, entity }: Owner) => ({ kind, id: entity.id });

/**
 * The size of a creature, in squares. It is stored in its default appearance, because a creature has
 * no field for it. The appearances without a size of their own take it from the token.
 */
export function sizeOf({ appearances, defaultAppearanceId }: Owner["entity"]): number {
  return appearances.find(({ id }) => id === defaultAppearanceId)?.size ?? USUAL_SIZE;
}

/** As it is shown now, with its active appearance. */
export function shownSizeOf(creature: Creature): number {
  const active = creature.appearances.find(({ id }) => id === creature.activeAppearanceId);
  return active?.size ?? sizeOf(creature);
}

/** Changes the size of a creature, on the maps too. */
export function resize(owner: Owner, size: number, tokens: TableState["tokens"]): CommandInput[] {
  const own = owner.kind === "creature" ? owner.entity.id : null;
  return [
    {
      type: "edit_appearance",
      owner: refOf(owner),
      appearanceId: owner.entity.defaultAppearanceId,
      changes: { size },
    },
    ...tokens
      .filter((token) => token.creatureId === own && token.size !== size)
      .map(({ id }): CommandInput => ({ type: "set_token_size", tokenId: id, size })),
  ];
}

/** An appearance that becomes the default one without a size would change that of the creature. */
function keepSize(owner: Owner, appearanceId: string): CommandInput[] {
  const next = owner.entity.appearances.find(({ id }) => id === appearanceId);
  const size = sizeOf(owner.entity);
  if (!next || next.size !== undefined || size === USUAL_SIZE) return [];
  return [{ type: "edit_appearance", owner: refOf(owner), appearanceId, changes: { size } }];
}

export function makeDefault(owner: Owner, appearanceId: string): CommandInput[] {
  const changes = { defaultAppearanceId: appearanceId };
  return [
    ...keepSize(owner, appearanceId),
    owner.kind === "creature"
      ? { type: "edit_creature", creatureId: owner.entity.id, changes }
      : { type: "edit_monster_template", templateId: owner.entity.id, changes },
  ];
}

export function removeAppearance(owner: Owner, appearanceId: string): CommandInput[] {
  const { appearances, defaultAppearanceId } = owner.entity;
  // The first that remains takes the place of the default one.
  const next = appearances.find(({ id }) => id !== appearanceId);
  return [
    ...(next && defaultAppearanceId === appearanceId ? keepSize(owner, next.id) : []),
    { type: "remove_appearance", owner: refOf(owner), appearanceId },
  ];
}

/** The one after the active one, from the first again after the last. */
export function nextAppearance({ appearances, activeAppearanceId }: Creature): string | undefined {
  const index = appearances.findIndex(({ id }) => id === activeAppearanceId);
  return appearances[(index + 1) % appearances.length]?.id;
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/** Those whose name contains each word of the search, by name: "Guard 2" comes before "Guard 10". */
export function searchByName<Item extends { readonly name: string }>(
  items: readonly Item[],
  search: string,
  language: string,
): Item[] {
  const words = plain(search).split(/\s+/);
  const { compare } = new Intl.Collator(language, { numeric: true });
  return items
    .filter(({ name }) => {
      const text = plain(name);
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => compare(a.name, b.name));
}

export function findOwner(
  { creatures, monsterTemplates }: Pick<TableState, "creatures" | "monsterTemplates">,
  id: string,
): Owner | undefined {
  const creature = creatures.find((other) => other.id === id);
  if (creature) return { kind: "creature", entity: creature };
  const template = monsterTemplates.find((other) => other.id === id);
  return template && { kind: "monster_template", entity: template };
}

/** How the token of each owner looks: a template makes monsters. */
export const looksOf = (owner: Owner): Creature["kind"] =>
  owner.kind === "creature" ? owner.entity.kind : "monster";
