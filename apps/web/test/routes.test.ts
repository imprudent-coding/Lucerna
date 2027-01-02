import { expect, test } from "vitest";
import { hrefOf, parseRoute, type Route } from "../src/routes.ts";

const table: Route = { page: "table", campaignId: "c1" };

test.each<Route>([
  { page: "login" },
  { page: "login", next: table },
  { page: "login", next: { page: "users" } },
  { page: "login", next: { page: "settings" } },
  { page: "setup" },
  { page: "campaigns" },
  { page: "users" },
  { page: "settings" },
  table,
  { page: "table", campaignId: "c1", sceneId: "s1" },
  { page: "login", next: { page: "table", campaignId: "c1", sceneId: "s1" } },
  { page: "players", key: "aB_-9" },
  { page: "not_found" },
])("the address of %j leads back to it", (route) => {
  expect(parseRoute(hrefOf(route))).toEqual(route);
});

test.each(["", "#", "#/", "#/campaigns/"])("%j is the list of the campaigns", (hash) => {
  expect(parseRoute(hash)).toEqual({ page: "campaigns" });
});

test.each([
  "#/nothing",
  "#/campaigns/a/b",
  "#/campaigns/a/scenes",
  "#/campaigns/a/scenes/",
  "#/campaigns/a/scenes/a%20b",
  "#/campaigns/a/scenes/b/c",
  "#/campaigns/a/others/b",
  "#/players/a/scenes/b",
  "#/players",
  "#/players/a%20b",
  "#/setup/x",
])("%j is unknown", (hash) => {
  expect(parseRoute(hash)).toEqual({ page: "not_found" });
});

test.each(["https://example.org", "//example.org", "javascript:alert(1)", "/login", "/players/k"])(
  "the login does not go on to %j",
  (next) => {
    const hash = `#/login?${new URLSearchParams({ next }).toString()}`;
    expect(parseRoute(hash)).toEqual({ page: "login" });
  },
);
