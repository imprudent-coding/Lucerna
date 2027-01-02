import type { Page } from "@playwright/test";

/** What the browser itself writes when nobody answers. */
const NO_ANSWER =
  /^Failed to load resource: net::ERR_(CONNECTION_REFUSED|CONNECTION_RESET|EMPTY_RESPONSE)|^WebSocket connection to .* failed/;

/** The errors of a page: those that nothing catches, and those in its console. */
export class Problems {
  readonly list: string[] = [];
  /** Only then is it right that the page has no answer. */
  isServerDown = false;

  constructor(page: Page) {
    page.on("pageerror", (error) => this.list.push(error.stack ?? error.message));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      if (this.isServerDown && NO_ANSWER.test(message.text())) return;
      this.list.push(`${message.text()} (${message.location().url})`);
    });
  }
}
