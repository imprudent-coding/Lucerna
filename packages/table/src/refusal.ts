import type { ProtocolError, TableState } from "@lucerna/schema";

/** Thrown while a command is applied, and turned into its result by `applyCommand`. */
export class Refusal extends Error {
  readonly error: ProtocolError;

  constructor(error: ProtocolError) {
    super(error.code);
    this.error = error;
  }
}

type Reason = NonNullable<Extract<ProtocolError, { code: "not_applicable" }>["params"]["reason"]>;

/** `id` is what the reason is about. */
export function refuseBecause(reason: Reason, id?: string): Refusal {
  const params = { reason, ...(id !== undefined && { id }) };
  return new Refusal({ code: "not_applicable", params });
}

type Referenced = Extract<ProtocolError, { code: "not_found" }>["params"]["of"];

export function notFound(of: Referenced, id: string): Refusal {
  return new Refusal({ code: "not_found", params: { of, id } });
}

export function notApplicable(): Refusal {
  return new Refusal({ code: "not_applicable", params: {} });
}

export function findById<Item extends { id: string }>(
  items: readonly Item[],
  of: Referenced,
  id: string,
): Item {
  const item = items.find((other) => other.id === id);
  if (!item) throw notFound(of, id);
  return item;
}

/** Like `findById`. An entity of another campaign is as if it did not exist. */
export function findInCampaign<Item extends { id: string; campaignId: string }>(
  { campaign }: TableState,
  items: readonly Item[],
  of: Referenced,
  id: string,
): Item {
  const item = findById(items, of, id);
  if (item.campaignId !== campaign.id) throw notFound(of, id);
  return item;
}
