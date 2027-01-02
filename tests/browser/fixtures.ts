import { test as base, expect, type Browser, type Page } from "@playwright/test";
import { Problems } from "./problems.ts";
import { Received } from "./received.ts";
import { Server } from "./server.ts";

export interface Screen {
  readonly page: Page;
  readonly received: Received;
  readonly problems: Problems;
}

/** A browser of its own, without any login. */
async function openScreen(browser: Browser): Promise<Screen> {
  const page = await (await browser.newContext()).newPage();
  return { page, received: new Received(page), problems: new Problems(page) };
}

/** Each test has its own empty server, the window of the GM and that of the players, without errors. */
export const test = base.extend<{ server: Server; gm: Screen; players: Screen }>({
  server: async ({}, use, testInfo) => {
    const server = await Server.create();
    await use(server);
    await server.remove();
    if (testInfo.status !== testInfo.expectedStatus) {
      await testInfo.attach("server.log", { body: server.log, contentType: "text/plain" });
    }
  },
  gm: async ({ browser }, use) => {
    const screen = await openScreen(browser);
    await use(screen);
    await screen.page.context().close();
    expect(screen.problems.list, "errors on the page of the GM").toEqual([]);
  },
  players: async ({ browser }, use) => {
    const screen = await openScreen(browser);
    await use(screen);
    await screen.page.context().close();
    expect(screen.problems.list, "errors on the page of the players").toEqual([]);
  },
});
