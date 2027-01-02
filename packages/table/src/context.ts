import type { ImageSize, TableState, UndoStep } from "@lucerna/schema";
import { notFound, Refusal } from "./refusal.ts";
import type { Sight } from "./sight.ts";

/** What a command needs and the state does not have. */
export interface CommandContext {
  /** A new random id at each call. Ids of tokens and creatures reach the players' screen. */
  newId: () => string;
  /** Size of an uploaded image, or nothing if it is missing or this campaign cannot use it. */
  findImage: (id: string) => ImageSize | undefined;
  /** Needed by `undo` and by the commands that it takes back, which fail without it. */
  history?: StepHistory;
  /** What was computed before for the same table, which makes it faster and changes nothing. */
  sight?: Sight;
}

export interface StepHistory {
  /** Of the campaign, before the command. A step has the one after it as its id. */
  revision: number;
  /** The last steps of the campaign that were not undone, from the newest. */
  readLast: (count: number) => readonly UndoStep[];
}

export function findImage(context: CommandContext, id: string): ImageSize {
  const image = context.findImage(id);
  if (!image) throw notFound("file", id);
  return { width: image.width, height: image.height };
}

const MAX_ATTEMPTS = 10;

/** Makes ids that no entity of the state has, so that nothing can be overwritten. */
export function idMaker(state: TableState, context: CommandContext): () => string {
  const { scenes, creatures, monsterTemplates, tokens } = state;
  const taken = new Set([...scenes, ...creatures, ...monsterTemplates, ...tokens].map(({ id }) => id)); // prettier-ignore
  return () => {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const id = context.newId();
      if (taken.has(id)) continue;
      taken.add(id);
      return id;
    }
    throw new Refusal({ code: "internal_error", params: {} });
  };
}
