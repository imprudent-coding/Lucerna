import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { App } from "../src/App.tsx";

test("the page shows only the name", () => {
  expect(renderToStaticMarkup(<App />)).toBe("<h1>Lucerna</h1>");
});
