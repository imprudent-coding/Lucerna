import type { AppearanceOwner, Changes, QuickCard, TableState } from "@lucerna/schema";
import { idMaker, type CommandContext } from "./context.ts";
import { findCreature, findTemplate } from "./creatures.ts";
import type { CommandOf } from "./handlers.ts";
import { findById, refuseBecause } from "./refusal.ts";

/** Changes the cards of a creature or of a template. */
function changeCards(
  state: TableState,
  owner: AppearanceOwner,
  change: (cards: readonly QuickCard[]) => QuickCard[],
): Changes {
  if (owner.kind === "monster_template") {
    const template = findTemplate(state, owner.id);
    return { monsterTemplates: [{ ...template, quickCards: change(template.quickCards) }] };
  }
  const creature = findCreature(state, owner.id);
  return { creatures: [{ ...creature, quickCards: change(creature.quickCards) }] };
}

export function addQuickCard(
  state: TableState,
  { owner, card: { uses, ...card } }: CommandOf<"add_quick_card">,
  context: CommandContext,
): Changes {
  return changeCards(state, owner, (cards) => {
    const newId = idMaker(state, context);
    let id = newId();
    while (cards.some((other) => other.id === id)) id = newId();
    return [...cards, { id, ...card, ...(uses && { uses: { remaining: uses.max, ...uses } }) }];
  });
}

export function editQuickCard(
  state: TableState,
  { owner, cardId, changes }: CommandOf<"edit_quick_card">,
): Changes {
  return changeCards(state, owner, (cards) => {
    const { uses: oldUses, link: oldLink, ...old } = findById(cards, "quick_card", cardId);
    const { uses: limit, link = oldLink, ...fields } = changes;
    const uses =
      limit === undefined
        ? oldUses
        : limit && { remaining: Math.min(oldUses?.remaining ?? limit.max, limit.max), ...limit };
    const edited: QuickCard = { ...old, ...fields, ...(uses && { uses }), ...(link && { link }) };
    return cards.map((card) => (card.id === cardId ? edited : card));
  });
}

export function removeQuickCard(
  state: TableState,
  { owner, cardId }: CommandOf<"remove_quick_card">,
): Changes {
  return changeCards(state, owner, (cards) => {
    findById(cards, "quick_card", cardId);
    return cards.filter(({ id }) => id !== cardId);
  });
}

export function reorderQuickCards(
  state: TableState,
  { owner, cardIds }: CommandOf<"reorder_quick_cards">,
): Changes {
  return changeCards(state, owner, (cards) => {
    const ordered = cardIds.map((id) => findById(cards, "quick_card", id));
    if (ordered.length !== cards.length) throw refuseBecause("changed_elsewhere");
    return ordered;
  });
}

export function setQuickCardUses(
  state: TableState,
  { creatureId, cardId, remaining }: CommandOf<"set_quick_card_uses">,
): Changes {
  return changeCards(state, { kind: "creature", id: creatureId }, (cards) => {
    const { uses } = findById(cards, "quick_card", cardId);
    if (!uses) throw refuseBecause("unlimited_uses", cardId);
    return cards.map((card) =>
      card.id === cardId ? { ...card, uses: { ...uses, remaining } } : card,
    );
  });
}
