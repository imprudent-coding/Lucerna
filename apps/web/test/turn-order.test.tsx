// @vitest-environment jsdom
import type { PlayersView } from "@lucerna/schema";
import { cleanup, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, expect, test } from "vitest";
import { createI18n } from "../src/i18n/i18n.ts";
import { WithTurnOrder } from "../src/players/TurnOrder.tsx";

afterEach(cleanup);

type TableView = Extract<PlayersView, { stage: "table" }>;
const settings = { visionMode: "party", language: "en", distanceUnit: "metres" } as const;

function tableOf(count: number, turn?: number): TableView {
  const ids = Array.from({ length: count }, (_, index) => `c${index + 1}`);
  return {
    stage: "table",
    ...settings,
    creatures: ids.map((id, index) => ({
      id,
      kind: index % 2 === 0 ? "character" : "monster",
      name: `Creature ${index + 1}`,
      markers: [],
      // Out of sight, a monster has only its name.
      ...(index % 2 === 0 && { imageId: `picture-${id}` }),
    })),
    initiative: ids,
    ...(turn && { turn: { creatureId: `c${turn}`, round: 2 } }),
  };
}

function show(first: PlayersView) {
  const i18n = createI18n("en");
  const page = (view: PlayersView) => (
    <I18nextProvider i18n={i18n}>
      <WithTurnOrder view={view} findImage={(id) => `/images/${id}`}>
        <p>{"map"}</p>
      </WithTurnOrder>
    </I18nextProvider>
  );
  const { rerender } = render(page(first));
  return (view: PlayersView) => rerender(page(view));
}
const names = () => screen.queryAllByRole("listitem").map((row) => row.querySelector(".turn-order-name")?.textContent); // prettier-ignore
const current = () => document.querySelector("[aria-current] .turn-order-name")?.textContent;

test("shows nothing before the first turn, then the order, the turn and the round", () => {
  const change = show(tableOf(3));
  expect(screen.queryByRole("list")).toBeNull();
  const map = screen.getByText("map");
  change(tableOf(3, 2));
  expect(screen.getByRole("heading", { name: "Round 2" })).toBeTruthy();
  expect(names()).toEqual(["Creature 1", "Creature 2", "Creature 3"]);
  expect(current()).toBe("Creature 2");
  const pictures = [...document.querySelectorAll("img")].map((image) => image.getAttribute("src"));
  expect(pictures).toEqual(["/images/picture-c1", "/images/picture-c3"]);
  // The map is not made again when the order comes and goes.
  expect(screen.getByText("map")).toBe(map);
});

test("of a long order shows the part around the turn, and how many others there are", () => {
  const change = show(tableOf(20, 1));
  expect(names()).toHaveLength(15);
  expect(screen.getByText("5 more")).toBeTruthy();
  for (let turn = 1; turn <= 20; turn++) {
    change(tableOf(20, turn));
    expect(names()).toHaveLength(15);
    expect(current()).toBe(`Creature ${turn}`);
  }
  expect(screen.getByText("5 more before")).toBeTruthy();
});

test("a frozen screen keeps the order, and the curtain takes it away", () => {
  const change = show(tableOf(3, 1));
  change({ stage: "frozen", ...settings, visionMode: "frozen" });
  expect(current()).toBe("Creature 1");
  const curtain: PlayersView = { stage: "curtain", ...settings, tips: [] };
  change(curtain);
  expect(names()).toEqual([]);
  change({ stage: "frozen", ...settings, visionMode: "frozen" });
  expect(names()).toEqual([]);
});

test("keeps the number of a long name apart, so that it is never cut", () => {
  const view = tableOf(2, 1);
  const name = "Hobgoblin captain of the Red Hand 2";
  const [first, ...others] = view.creatures;
  if (!first) throw new Error("There is nobody");
  show({ ...view, creatures: [{ ...first, name }, ...others] });
  expect(names()[0]).toBe(name);
  expect(document.querySelector("[aria-current] b")?.textContent).toBe("2");
});

test("shows the markers of a creature, the most serious first, and who is dead", () => {
  const view = tableOf(3, 1);
  const [first, second, third] = view.creatures;
  if (!first || second?.kind !== "monster" || !third) throw new Error("There is nobody");
  const markers = (["deafened", "prone", "poisoned", "blinded", "stunned"] as const).map((condition) => ({ type: "condition", condition }) as const); // prettier-ignore
  show({
    ...view,
    creatures: [{ ...first, markers }, { ...second, wounded: true }, { ...third, markers: [{ type: "dead" }] }], // prettier-ignore
  });
  const lists = screen.getAllByRole("list", { name: "Markers" }).map((list) => list.textContent);
  expect(lists).toEqual(["StunnedBlindedPoisonedProne+1", "Wounded", "Dead"]);
  expect(document.querySelector("[data-vital=dead] .turn-order-name")?.textContent).toBe("Creature 3"); // prettier-ignore
});
