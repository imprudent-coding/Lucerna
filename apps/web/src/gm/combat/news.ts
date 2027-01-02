import type { StatusMarker, StepSummary, TableState } from "@lucerna/schema";
import { nameOf } from "./describe.ts";

/** Something that the GM must know, until it is dismissed. The name stays if the creature is deleted. */
export type NewsItem = {
  readonly key: string;
  readonly stepId: number;
  readonly name: string;
} & (
  | { readonly kind: "expired"; readonly marker: StatusMarker }
  | { readonly kind: "check"; readonly difficulty: number }
);

export interface News {
  readonly items: readonly NewsItem[];
  /** The newest step that was read. */
  readonly readId: number;
  /** The last one that there was: the same again changes nothing. */
  readonly lastStep: StepSummary | undefined;
}

export const NO_NEWS: News = { items: [], readId: 0, lastStep: undefined };

/**
 * The server tells only the news of the last step, and the next one would hide them. So they are kept here, and
 * go away with an undo of their step. What was dismissed does not come back when a later step is undone.
 */
export function readStep(news: News, state: TableState): News {
  const { lastStep } = state;
  if (lastStep === news.lastStep) return news;
  const id = lastStep?.id ?? 0;
  const kept = news.items.filter(({ stepId }) => stepId <= id);
  if (!lastStep || id <= news.readId) return { ...news, items: kept, lastStep };
  const common = (creatureId: string, kind: string, index: number) => ({
    key: `${id}-${kind}-${index}`,
    stepId: id,
    name: nameOf(state, creatureId) ?? "",
  });
  return {
    lastStep,
    readId: id,
    items: [
      ...kept,
      ...(lastStep.concentrationChecks ?? []).map(({ creatureId, difficulty }, index) => ({
        ...common(creatureId, "check", index),
        kind: "check" as const,
        difficulty,
      })),
      ...lastStep.expired.map(({ creatureId, marker }, index) => ({
        ...common(creatureId, "expired", index),
        kind: "expired" as const,
        marker,
      })),
    ],
  };
}
