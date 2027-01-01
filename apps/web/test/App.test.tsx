// @vitest-environment jsdom
import type { Language } from "@lucerna/schema";
import { act, cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import { createI18n, syncDocument } from "../src/i18n/i18n.ts";
import { readSavedLanguage } from "../src/i18n/language.ts";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(Response.json({ status: "ok" }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function renderApp(language: Language = "en") {
  const i18n = createI18n(language);
  syncDocument(i18n);
  // Inside an async act, the answer of the mocked server is already shown when this ends.
  await act(async () => {
    render(
      <I18nextProvider i18n={i18n}>
        <App backend={null} />
      </I18nextProvider>,
    );
    await Promise.resolve();
  });
}

test("the shell shows the name, what it is and the source code link", async () => {
  await renderApp();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Lucerna");
  expect(screen.getByRole("main").textContent).toContain("virtual tabletop");
  const link = screen.getByRole("link", { name: "Source code" });
  expect(link.getAttribute("href")).toBe("https://github.com/imprudent-coding/lucerna");
  const demo = screen.getByRole("link", { name: "Light and vision demo" });
  expect(demo.getAttribute("href")).toBe("/demo");
});

test("the switch changes the interface, the page and the saved choice", async () => {
  await renderApp();
  expect(document.documentElement.lang).toBe("en");
  expect(document.title).toBe("Lucerna: virtual tabletop");
  expect(readSavedLanguage()).toBeNull();

  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Italiano" }));

  expect(screen.getByRole("link", { name: "Codice sorgente" })).toBeTruthy();
  expect(screen.getByRole("group", { name: "Lingua" })).toBeTruthy();
  expect(document.documentElement.lang).toBe("it");
  expect(document.title).toBe("Lucerna: tavolo da gioco virtuale");
  expect(readSavedLanguage()).toBe("it");
});

test("the switch works from the keyboard and tells the current language", async () => {
  await renderApp("it");
  const english = screen.getByRole("button", { name: "English" });
  const italian = screen.getByRole("button", { name: "Italiano" });
  expect(italian.getAttribute("aria-pressed")).toBe("true");
  expect(english.getAttribute("aria-pressed")).toBe("false");

  const user = userEvent.setup();
  await user.tab();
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

test("the status is checking until the server answers, then reachable", async () => {
  const answer = Promise.withResolvers<Response>();
  fetchMock.mockReturnValue(answer.promise);
  await renderApp();
  expect(screen.getByRole("status").textContent).toBe("Server: checking…");
  expect(fetchMock.mock.calls[0]?.[0]).toBe("/health");

  await act(async () => {
    answer.resolve(Response.json({ status: "ok" }));
    await answer.promise;
  });
  expect(await screen.findByText("Server: reachable")).toBeTruthy();
});

test.each([
  ["a network error", () => Promise.reject(new TypeError("Failed to fetch"))],
  ["an HTTP error", () => Promise.resolve(Response.json({ status: "ok" }, { status: 503 }))],
  ["another status", () => Promise.resolve(Response.json({ status: "starting" }))],
  ["a page instead of JSON", () => Promise.resolve(new Response("<!doctype html>"))],
  ["an empty JSON", () => Promise.resolve(Response.json(null))],
])("the server is unreachable after %s", async (_, answer) => {
  fetchMock.mockImplementation(answer);
  await renderApp();
  expect(await screen.findByText("Server: unreachable")).toBeTruthy();
});

test("the server is unreachable if it never answers", async () => {
  vi.useFakeTimers();
  fetchMock.mockImplementation(
    (_, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  );
  await renderApp();
  expect(screen.getByRole("status").textContent).toBe("Server: checking…");
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(screen.getByRole("status").textContent).toBe("Server: unreachable");
});
