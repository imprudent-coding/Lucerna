import type { Creature, MonsterTemplate, TableState } from "@lucerna/schema";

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

/** As it is shown now, with its active appearance. */
export function shownSizeOf({ appearances, activeAppearanceId, size }: Creature): number {
  return appearances.find(({ id }) => id === activeAppearanceId)?.size ?? size;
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
