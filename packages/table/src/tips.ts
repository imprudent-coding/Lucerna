import type { Changes, TableState, Tip } from "@lucerna/schema";
import { idMaker, type CommandContext } from "./context.ts";
import type { CommandOf } from "./handlers.ts";
import { findById, refuseBecause } from "./refusal.ts";
import { findScene } from "./scenes.ts";

const withTips = ({ campaign }: TableState, tips: Tip[]): Changes => ({
  campaign: { ...campaign, tips },
});

function checkScene(state: TableState, tip: CommandOf<"add_tip">["tip"]): void {
  if (tip.scope === "scene") findScene(state, tip.sceneId);
}

export function addTip(
  state: TableState,
  { tip }: CommandOf<"add_tip">,
  context: CommandContext,
): Changes {
  checkScene(state, tip);
  const { tips } = state.campaign;
  const taken = new Set([...tips, ...state.otherGeneralTips].map(({ id }) => id));
  const newId = idMaker(state, context);
  let id = newId();
  while (taken.has(id)) id = newId();
  return withTips(state, [...tips, { id, ...tip }]);
}

export function editTip(state: TableState, { tipId, tip }: CommandOf<"edit_tip">): Changes {
  const { tips } = state.campaign;
  findById(tips, "tip", tipId);
  checkScene(state, tip);
  return withTips(state, tips.map((other) => (other.id === tipId ? { id: tipId, ...tip } : other))); // prettier-ignore
}

export function removeTip(state: TableState, { tipId }: CommandOf<"remove_tip">): Changes {
  const { tips } = state.campaign;
  findById(tips, "tip", tipId);
  return withTips(state, tips.filter(({ id }) => id !== tipId)); // prettier-ignore
}

export function reorderTips(state: TableState, { tipIds }: CommandOf<"reorder_tips">): Changes {
  const { tips } = state.campaign;
  const ordered = tipIds.map((id) => findById(tips, "tip", id));
  if (ordered.length !== tips.length) throw refuseBecause("changed_elsewhere");
  return withTips(state, ordered);
}
