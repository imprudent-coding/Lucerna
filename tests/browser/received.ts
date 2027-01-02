import { expect, type Page, type WebSocket } from "@playwright/test";
import { playersServerMessageSchema, type PlayersView } from "../../packages/schema/src/index.ts";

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

  #socket: WebSocket | null = null;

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
      this.#socket = socket;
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

  /** The next message of this type. Call it before what makes the server send it. */
  async next(type: string): Promise<void> {
    if (!this.#socket) throw new Error("The page has no socket");
    await this.#socket.waitForEvent("framereceived", ({ payload }) => {
      const message = JSON.parse(payload.toString()) as { type?: unknown };
      return message.type === type;
    });
  }

  messages(): unknown[] {
    return this.#items
      .filter(({ from }) => from === "message of the socket")
      .map(({ content }) => JSON.parse(content.toString()) as unknown);
  }
}

/** What can give a creature away. */
export interface Traces {
  readonly name: string;
  readonly creatureId: string;
  readonly appearanceId: string;
  readonly imageId: string;
  readonly tokenId: string;
}

/** From what the GM received. The creature has one appearance and one token. */
export function tracesOfCreature(gm: Received, name: string): Traces {
  const objects = gm.messages().flatMap(listObjects);
  const creature = objects.find((object) => object.name === name && "activeAppearanceId" in object);
  const [appearance] = listObjects(creature?.appearances);
  const token = objects.find(({ creatureId }) => creature && creatureId === creature.id);
  const textOf = (value: unknown) => {
    if (typeof value !== "string") throw new Error(`The GM did not receive all of ${name}`);
    return value;
  };
  return {
    name,
    creatureId: textOf(creature?.id),
    appearanceId: textOf(appearance?.id),
    imageId: textOf(appearance?.imageId),
    tokenId: textOf(token?.id),
  };
}

type TableView = Extract<PlayersView, { stage: "table" }>;
type SceneView = NonNullable<TableView["scene"]>;

/** All the views so far. The schema refuses any field that it does not know. */
function viewsOf(players: Received): TableView[] {
  return players.messages().flatMap((message) => {
    const parsed = playersServerMessageSchema.parse(message);
    if (parsed.type !== "view") return [];
    if (parsed.view.stage !== "table") throw new Error(`Unexpected view: ${parsed.view.stage}`);
    return [parsed.view];
  });
}

export const scenesOf = (players: Received): SceneView[] =>
  viewsOf(players).flatMap(({ scene }) => (scene ? [scene] : []));

/** The ids of every wall, door, window, light and zone that the GM has received so far. */
export function idsOfElements(gm: Received): string[] {
  const isElement = (object: Record<string, unknown>) =>
    ["points", "from", "polygon", "bright"].some((field) => field in object);
  const ids = gm.messages().flatMap(listObjects).filter(isElement).map(({ id }) => id); // prettier-ignore
  return [...new Set(ids)].filter((id) => typeof id === "string");
}

/**
 * Every view that the players received has these creatures and nothing else on the scene, and no view
 * has anything before the scene is shown. The schema refuses any field that it does not know.
 */
export function expectOnlyInViews(players: Received, creatures: readonly Traces[]): void {
  const views = viewsOf(players);
  expect(views.length).toBeGreaterThan(0);
  for (const view of views) {
    const { scene, initiative, turn } = view;
    const shown = scene ? creatures : [];
    expect({
      creatures: view.creatures.map(({ id, name, imageId }) => ({ id, name, imageId })),
      tokens: (scene?.tokens ?? []).map(({ id, creatureId }) => ({ id, creatureId })),
      others: [initiative, turn ?? [], scene?.effects ?? [], scene?.lights ?? []].flat(),
    }).toEqual({
      creatures: shown.map(({ creatureId, name, imageId }) => ({ id: creatureId, name, imageId })),
      tokens: shown.map(({ tokenId, creatureId }) => ({ id: tokenId, creatureId })),
      others: [],
    });
  }
}

function listObjects(value: unknown): Record<string, unknown>[] {
  if (typeof value !== "object" || value === null) return [];
  const inside = Object.values(value).flatMap(listObjects);
  return Array.isArray(value) ? inside : [value as Record<string, unknown>, ...inside];
}
