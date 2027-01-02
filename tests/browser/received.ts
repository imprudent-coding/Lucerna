import type { Page } from "@playwright/test";

interface Item {
  /** Where it came from, for the message of a failed test. */
  readonly from: string;
  readonly content: Buffer;
}

/** Everything that the server sends to a page, from before it is opened. */
export class Received {
  readonly #items: Item[] = [];
  readonly #unread: string[] = [];
  readonly #reading = new Set<Promise<void>>();

  constructor(page: Page) {
    const add = (from: string, content: string | Buffer) =>
      this.#items.push({ from, content: Buffer.from(content) });
    page.on("response", (response) => {
      const from = `answer of ${new URL(response.url()).pathname}`;
      add(`address and headers, ${from}`, response.url() + JSON.stringify(response.headers()));
      const reading = response.body().then(
        (body) => void add(from, body),
        () => void this.#unread.push(from),
      );
      this.#reading.add(reading);
      void reading.then(() => this.#reading.delete(reading));
    });
    page.on("websocket", (socket) => {
      socket.on("framereceived", ({ payload }) => add("message of the socket", payload));
    });
  }

  /** What has any of the texts inside. It fails if something could not be searched. */
  async find(texts: readonly string[]): Promise<string[]> {
    await Promise.all(this.#reading);
    if (this.#unread.length > 0) throw new Error(`Not read: ${this.#unread.join(", ")}`);
    return this.#items.flatMap(({ from, content }) =>
      texts.filter((text) => content.includes(text)).map((text) => `"${text}" in the ${from}`),
    );
  }

  messages(): unknown[] {
    return this.#items
      .filter(({ from }) => from === "message of the socket")
      .map(({ content }) => JSON.parse(content.toString()) as unknown);
  }
}

/** The name of a creature and the ids of it, its appearances, its pictures and its tokens. */
export function tracesOfCreature(gm: Received, name: string): string[] {
  const objects = gm.messages().flatMap(listObjects);
  const traces = new Set([name]);
  const ids = new Set<unknown>();
  for (const object of objects) {
    if (object.name !== name || !("activeAppearanceId" in object)) continue;
    ids.add(object.id);
    for (const { id, imageId } of listObjects(object.appearances)) {
      for (const value of [id, imageId]) if (typeof value === "string") traces.add(value);
    }
  }
  for (const { id, creatureId } of objects) if (ids.has(creatureId)) ids.add(id);
  for (const id of ids) traces.add(String(id));
  return [...traces];
}

function listObjects(value: unknown): Record<string, unknown>[] {
  if (typeof value !== "object" || value === null) return [];
  const inside = Object.values(value).flatMap(listObjects);
  return Array.isArray(value) ? inside : [value as Record<string, unknown>, ...inside];
}
