import type { ImageSize, TableState } from "@lucerna/schema";
import { notFound, Refusal } from "./refusal.ts";

/** What a command needs and the state does not have. */
export interface CommandContext {
  /** A new random id at each call. Ids of tokens and creatures reach the players' screen. */
  newId: () => string;
  /** Size of an uploaded image, or nothing if it is missing or this campaign cannot use it. */
  findImage: (id: string) => ImageSize | undefined;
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
