import type { TableState } from "@lucerna/schema";
import { playersFileIds } from "@lucerna/table";
import type {
  Backend,
  BackendError,
  PlayersTable,
  Result,
  UploadedImage,
} from "../backend/backend.ts";
import { createMemoryBackend, type MemoryData } from "../backend/memory-backend.ts";
import { prepareImage } from "./prepare-image.ts";
import {
  CAMPAIGN_ID,
  GM_CHANNEL,
  GM_LOCK,
  PLAYERS_CHANNEL,
  SAMPLE_PLAYERS_KEY,
  type Campaign,
  type GmMessage,
  type Operation,
  type PlayersMessage,
  type StoredImage,
} from "./sync.ts";

export interface Sample {
  /** With the ids of these images. */
  createTable: (language: string, images: ReadonlyMap<string, StoredImage>) => TableState;
  drawImages: () => Promise<Map<string, StoredImage>>;
}

export interface GmBackend extends Backend {
  /** The sample as at the beginning, for every GM screen. */
  reset: (language: string) => Promise<Result<unknown>>;
}

const fail = (error: BackendError): { ok: false; error: BackendError } => ({ ok: false, error });
const LOST = fail({ code: "connection_lost", params: {} });
const sampleKeys = () => new Map([[SAMPLE_PLAYERS_KEY, CAMPAIGN_ID]]);

/**
 * The backend of a GM screen. The first one of the browser has the campaign, in memory. The others
 * keep a copy and ask it for every change; when its page closes, one of them goes on with its copy.
 * Resolved when there is a campaign to show.
 */
export function createGmBackend(sample: Sample, language: string): Promise<GmBackend> {
  const data: MemoryData & Campaign = {
    users: [{ id: "gm", name: "GM", role: "gm", disabled: false, password: "" }],
    currentUserId: "gm",
    tables: [],
    histories: new Map(),
    images: new Map(),
    playersKeys: new Map(),
  };
  const memory = createMemoryBackend(data);
  const ownTable = memory.openGmTable(CAMPAIGN_ID);
  const self = crypto.randomUUID();
  const gmChannel = new BroadcastChannel(GM_CHANNEL);
  const playersChannel = new BroadcastChannel(PLAYERS_CHANNEL);
  const post = (message: GmMessage) => gmChannel.postMessage(message);
  const postToPlayers = (message: PlayersMessage) => playersChannel.postMessage(message);

  let hasCampaign = false;
  const pending = new Map<string, (result: Result<unknown>) => void>();
  const settleLost = () => {
    for (const settle of pending.values()) settle(LOST);
    pending.clear();
  };

  const adopt = ({ tables, histories, images, playersKeys }: Campaign) => {
    const known = data.images;
    data.tables = tables;
    data.histories = histories;
    data.playersKeys = playersKeys;
    // The same file again would be another map for the view.
    data.images = new Map([...images].map(([id, image]) => [id, known.get(id) ?? image]));
    memory.refresh();
  };
  const share = () => {
    const { tables, histories, images, playersKeys } = data;
    post({ type: "campaign", from: self, campaign: { tables, histories, images, playersKeys } });
  };

  const perform = async (operation: Operation): Promise<Result<unknown>> => {
    switch (operation.type) {
      case "send":
        return ownTable.send(operation.command);
      case "create_link":
        return memory.requests.createPlayersLink(CAMPAIGN_ID);
      case "revoke_link":
        return memory.requests.revokePlayersLink(CAMPAIGN_ID);
      case "add_image": {
        const { image } = operation;
        const id = crypto.randomUUID();
        data.images.set(id, image);
        return { ok: true, value: { id, width: image.width, height: image.height } };
      }
      case "reset": {
        // The campaign can come from a tab with an older sample.
        const images = await sample.drawImages();
        adopt({
          tables: [sample.createTable(operation.language, images)],
          // The revision goes on, so that a window cannot ask to undo a step with the same number.
          histories: new Map(
            [...data.histories].map(([id, { revision }]) => [id, { revision, steps: [] }]),
          ),
          images,
          // That of the start page, and a newer one that a players' screen may be using.
          playersKeys: new Map([...sampleKeys(), ...data.playersKeys]),
        });
        return { ok: true, value: undefined };
      }
    }
  };
  const run = async (operation: Operation): Promise<Result<unknown>> => {
    if (hasCampaign) {
      const result = await perform(operation);
      // Before the answer, so that who asked already has the change.
      if (result.ok) share();
      return result;
    }
    const id = crypto.randomUUID();
    const answer = new Promise<Result<unknown>>((resolve) => pending.set(id, resolve));
    post({ type: "ask", id, operation });
    return answer;
  };

  interface PlayersTab {
    table: PlayersTable;
    close: () => void;
    /** Before the screen was frozen, for a tab that opens now. */
    last?: PlayersMessage;
  }
  const screens = new Map<string, PlayersTab>();
  const sendView = (key: string, isNew = false) => {
    const screen = screens.get(key);
    const { content: view, error } = screen?.table.getSnapshot() ?? {};
    if (error) {
      screen?.close();
      screens.delete(key);
      postToPlayers({ type: "link_not_valid", key });
    } else if (screen && view) {
      const images = new Map<string, Blob>();
      for (const id of playersFileIds(view)) {
        const source = screen.table.imageSource(id);
        if (source instanceof Blob) images.set(id, source);
      }
      const message: PlayersMessage = { type: "view", key, view, images };
      if (view.stage !== "frozen") screen.last = message;
      else if (isNew && screen.last) postToPlayers(screen.last);
      postToPlayers(message);
    }
  };
  playersChannel.onmessage = ({ data: message }: MessageEvent<PlayersMessage>) => {
    if (message.type !== "hello" || !hasCampaign) return;
    const { key } = message;
    if (screens.has(key)) return sendView(key, true);
    const table = memory.openPlayersTable(key);
    screens.set(key, { table, close: table.subscribe(() => sendView(key)) });
  };

  const uploadImage: Backend["requests"]["uploadImage"] = async (_id, kind, file, options = {}) => {
    options.onProgress?.(0);
    const image = await prepareImage(file, kind);
    if (options.signal?.aborted) return fail({ code: "cancelled", params: {} });
    if (!image.ok) return image;
    return (await run({ type: "add_image", image: image.value })) as Result<UploadedImage>;
  };
  const backend: GmBackend = {
    ...memory,
    requests: {
      ...memory.requests,
      createPlayersLink: () => run({ type: "create_link" }) as Promise<Result<string>>,
      revokePlayersLink: () => run({ type: "revoke_link" }) as Promise<Result>,
      uploadImage,
    },
    openGmTable: (id) => ({
      ...memory.openGmTable(id),
      send: (command) =>
        run({ type: "send", command }) as Promise<Result<{ createdIds: readonly string[] }>>,
    }),
    reset: (language) => run({ type: "reset", language }),
  };

  return new Promise((resolve, reject) => {
    let owner: string | undefined;
    gmChannel.onmessage = ({ data: message }: MessageEvent<GmMessage>) => {
      switch (message.type) {
        case "join":
          if (hasCampaign) share();
          return;
        case "ask":
          if (!hasCampaign) return;
          void run(message.operation).then((result) =>
            post({ type: "answer", id: message.id, result }),
          );
          return;
        case "answer":
          pending.get(message.id)?.(message.result);
          pending.delete(message.id);
          return;
        case "campaign":
          if (hasCampaign) return;
          // What was asked to the one before has no answer any more.
          if (owner !== message.from) settleLost();
          owner = message.from;
          adopt(message.campaign);
          resolve(backend);
      }
    };
    post({ type: "join" });

    const takeCampaign = async () => {
      if (data.tables.length === 0) {
        const images = await sample.drawImages();
        adopt({
          tables: [sample.createTable(language, images)],
          histories: new Map(),
          images,
          playersKeys: sampleKeys(),
        });
      }
      ownTable.subscribe(() => {});
      await Promise.resolve();
      hasCampaign = true;
      settleLost();
      share();
      postToPlayers({ type: "gm_ready" });
      resolve(backend);
      // The browser takes the lock back when the page closes.
      return new Promise<never>(() => {});
    };
    navigator.locks.request(GM_LOCK, takeCampaign).catch(reject);
  });
}
