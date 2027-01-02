import type { ImageSize, PlayersView, TableState } from "@lucerna/schema";
import type { CommandInput, Result } from "../backend/backend.ts";

// How the tabs of the preview talk to each other. See docs/decisions/0014.

export const CAMPAIGN_ID = "sample";
/** In the address of the players' screen. Always the same, so that it finds the sample again. */
export const SAMPLE_PLAYERS_KEY = "sample-screen";
/** How the ids of the images of the sample start. Those of the visitor are random. */
export const SAMPLE_IMAGE = "sample-";

/** Held by the GM screen that has the campaign, until its page closes. */
export const GM_LOCK = "lucerna-preview-gm";
/** Between GM screens, with everything in it. A players' screen never opens it. */
export const GM_CHANNEL = "lucerna-preview-gm";
/** What the players can know, and nothing else. */
export const PLAYERS_CHANNEL = "lucerna-preview-players";

export type StoredImage = ImageSize & { source: Blob };

/** All that the GM screens share. */
export interface Campaign {
  tables: TableState[];
  images: Map<string, StoredImage>;
  playersKeys: Map<string, string>;
}

/** What changes the campaign. Only the GM screen that has it runs them. */
export type Operation =
  | { type: "send"; command: CommandInput }
  | { type: "create_link" }
  | { type: "revoke_link" }
  | { type: "add_image"; image: StoredImage }
  | { type: "reset"; language: string };

export type GmMessage =
  | { type: "join" }
  /** `from` changes when another GM screen takes the campaign. */
  | { type: "campaign"; from: string; campaign: Campaign }
  | { type: "ask"; id: string; operation: Operation }
  | { type: "answer"; id: string; result: Result<unknown> };

export type PlayersMessage =
  /** From a players' screen that opens, or that finds another GM screen. */
  | { type: "hello"; key: string }
  | { type: "gm_ready" }
  /** `images` are those that the view names. */
  | { type: "view"; key: string; view: PlayersView; images: Map<string, Blob> }
  | { type: "link_not_valid"; key: string };

const GM_CHECK_MS = 1000;

/** Tells again and again whether a GM screen is open in this browser. */
export function watchGm(listener: (isOpen: boolean) => void): () => void {
  let isOver = false;
  const check = async () => {
    const { held = [] } = await navigator.locks.query();
    if (!isOver) listener(held.some(({ name }) => name === GM_LOCK));
  };
  void check();
  const timer = setInterval(() => void check(), GM_CHECK_MS);
  return () => {
    isOver = true;
    clearInterval(timer);
  };
}
