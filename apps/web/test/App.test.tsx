// @vitest-environment jsdom
import type { Language } from "@lucerna/schema";
import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import { createMemoryBackend } from "../src/backend/memory-backend.ts";
import { createSampleData } from "../src/backend/sample.ts";
import { createI18n, syncDocument } from "../src/i18n/i18n.ts";
import { readSavedLanguage } from "../src/i18n/language.ts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
  localStorage.clear();
});

/** The login page, which has no account to take the language from. */
async function renderApp(language: Language = "en") {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  delete data.currentUserId;
  const i18n = createI18n(language);
  syncDocument(i18n);
  render(
    <I18nextProvider i18n={i18n}>
      <App backend={createMemoryBackend(data)} />
    </I18nextProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
}

test("every page shows the name and the source code link", async () => {
  await renderApp();
  expect(screen.getByRole("banner").textContent).toContain("Lucerna");
  const link = screen.getByRole("link", { name: "Source code" });
  expect(link.getAttribute("href")).toBe("https://github.com/imprudent-coding/lucerna");
});

test("the switch changes the interface, the page and the saved choice", async () => {
  await renderApp();
  expect(document.documentElement.lang).toBe("en");
  expect(document.title).toBe("Log in – Lucerna");
  expect(readSavedLanguage()).toBeNull();

  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Italiano" }));

  expect(screen.getByRole("link", { name: "Codice sorgente" })).toBeTruthy();
  expect(screen.getByRole("group", { name: "Lingua" })).toBeTruthy();
  expect(document.documentElement.lang).toBe("it");
  expect(document.title).toBe("Accedi – Lucerna");
  expect(readSavedLanguage()).toBe("it");
});

test("the switch works from the keyboard and tells the current language", async () => {
  await renderApp("it");
  const english = screen.getByRole("button", { name: "English" });
  const italian = screen.getByRole("button", { name: "Italiano" });
  expect(italian.getAttribute("aria-pressed")).toBe("true");
  expect(english.getAttribute("aria-pressed")).toBe("false");

  const user = userEvent.setup();
  // The focus starts from the title, which is after it.
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(italian);
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(english);
  await user.keyboard("{Enter}");
  expect(english.getAttribute("aria-pressed")).toBe("true");
  expect(italian.getAttribute("aria-pressed")).toBe("false");
});

test("the language changes even when the storage is blocked", async () => {
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("blocked", "SecurityError");
  });
  await renderApp();
  await userEvent.setup().click(screen.getByRole("button", { name: "Italiano" }));
  expect(screen.getByRole("link", { name: "Codice sorgente" })).toBeTruthy();
  expect(readSavedLanguage()).toBeNull();
});
