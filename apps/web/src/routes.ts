import { idSchema } from "@lucerna/schema";
import { useEffect, useMemo, useSyncExternalStore } from "react";

/** What an address shows. Addresses are after the `#`: see docs/decisions/0016. */
export type Route =
  /** `next` is the page to show after the login. */
  | { page: "login"; next?: Route }
  | { page: "setup" }
  | { page: "campaigns" }
  | { page: "table"; campaignId: string }
  /** The key of the players' screen is a secret. */
  | { page: "players"; key: string }
  | { page: "not_found" };

/** Never an address outside the interface, whatever the text is. */
export function parseRoute(hash: string): Route {
  const [path = "", query] = hash.replace(/^#/, "").split("?", 2);
  const [first = "", second, ...others] = path.replace(/^\/|\/$/g, "").split("/");
  if (others.length > 0) return { page: "not_found" };
  if (second !== undefined) {
    if (!idSchema.safeParse(second).success) return { page: "not_found" };
    if (first === "campaigns") return { page: "table", campaignId: second };
    if (first === "players") return { page: "players", key: second };
    return { page: "not_found" };
  }
  switch (first) {
    case "":
    case "campaigns":
      return { page: "campaigns" };
    case "setup":
      return { page: "setup" };
    case "login": {
      const next = new URLSearchParams(query).get("next");
      const route = next === null ? undefined : parseRoute(next);
      return route?.page === "table" ? { page: "login", next: route } : { page: "login" };
    }
    default:
      return { page: "not_found" };
  }
}

export function hrefOf(route: Route): string {
  switch (route.page) {
    case "login":
      return route.next
        ? `#/login?${new URLSearchParams({ next: hrefOf(route.next).slice(1) }).toString()}`
        : "#/login";
    case "setup":
      return "#/setup";
    case "campaigns":
      return "#/campaigns";
    case "table":
      return `#/campaigns/${route.campaignId}`;
    case "players":
      return `#/players/${route.key}`;
    case "not_found":
      return "#/not-found";
  }
}

export function navigate(route: Route): void {
  window.location.hash = hrefOf(route);
}

const subscribe = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return useMemo(() => parseRoute(hash), [hash]);
}

/** Goes elsewhere without leaving this address in the history. */
export function Redirect({ to }: { to: Route }): null {
  const href = hrefOf(to);
  useEffect(() => window.location.replace(href), [href]);
  return null;
}
