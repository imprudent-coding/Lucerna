import { ambientLightSchema, type Language } from "@lucerna/schema";
import { useId, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { formatDistance } from "../i18n/format.ts";
import { LanguageSwitch } from "../LanguageSwitch.tsx";
import "./demo.css";
import { DemoMap } from "./DemoMap.tsx";
import { TOKEN_COLORS, type Viewer } from "./picture.ts";
import { randomSeed, readSeed, showSeed } from "./seed.ts";
import { Timings } from "./timings.ts";
import { TimingsPanel } from "./TimingsPanel.tsx";
import {
  changeCharacter,
  createWorld,
  DARKVISION_RANGE,
  moveCharacter,
  setAmbientLight,
} from "./world.ts";

const ARROWS: Partial<Record<string, readonly [x: number, y: number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Shows the light and vision engine on a generated map. It is not part of the game. */
export default function DemoPage({ homeHref = "/" }: { homeHref?: string }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [seed, setSeed] = useState(() => readSeed(window.location.search));
  const [world, setWorld] = useState(() => createWorld(seed));
  const [viewer, setViewer] = useState<Viewer>("party");
  const [selectedId, setSelectedId] = useState("c1");
  const [timings] = useState(() => new Timings());

  const creatures = world.views.map((view) => view.creature);
  const selectedIndex = creatures.findIndex((creature) => creature.id === selectedId);
  const selected = creatures[selectedIndex];
  const gridSize = world.scene.grid.size;
  const squareOf = (coordinate: number) => Math.floor(coordinate / gridSize) + 1;

  const createMap = () => {
    const next = randomSeed();
    showSeed(next);
    setSeed(next);
    setWorld(createWorld(next));
  };

  const moveWithArrows = (event: KeyboardEvent, characterId: string) => {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    setSelectedId(characterId);
    setWorld((current) => {
      const view = current.views.find(({ creature }) => creature.id === characterId);
      if (!view) return current;
      const [x, y] = view.creature.position;
      const target = [x + arrow[0] * gridSize, y + arrow[1] * gridSize] as const;
      return moveCharacter(current, characterId, target);
    });
  };

  return (
    <div className="demo">
      <header>
        <a href={homeHref}>{t("demo.back")}</a>
        <LanguageSwitch />
      </header>
      <main>
        <div className="demo-controls">
          <h1>{t("demo.title")}</h1>
          <p>{t("demo.help")}</p>

          <fieldset>
            <legend>{t("demo.ambientLight.label")}</legend>
            {ambientLightSchema.options.map((ambientLight) => (
              <label key={ambientLight}>
                <input
                  type="radio"
                  name={`${id}-ambient`}
                  checked={world.ambientLight === ambientLight}
                  onChange={() => setWorld((current) => setAmbientLight(current, ambientLight))}
                />
                {t(`demo.ambientLight.${ambientLight}`)}
              </label>
            ))}
          </fieldset>

          <label className="demo-viewer">
            {t("demo.viewer.label")}
            <select value={viewer} onChange={(event) => setViewer(event.target.value as Viewer)}>
              <option value="party">{t("demo.viewer.party")}</option>
              {creatures.map((creature, i) => (
                <option key={creature.id} value={creature.id}>
                  {t("demo.character", { number: i + 1 })}
                </option>
              ))}
              <option value="everything">{t("demo.viewer.everything")}</option>
            </select>
          </label>

          <fieldset aria-describedby={`${id}-help`}>
            <legend>{t("demo.characters")}</legend>
            <p id={`${id}-help`}>{t("demo.charactersHelp")}</p>
            {creatures.map((creature, i) => (
              <button
                key={creature.id}
                type="button"
                aria-pressed={creature.id === selectedId}
                style={{ borderInlineStartColor: TOKEN_COLORS[i] }}
                onClick={() => setSelectedId(creature.id)}
                onKeyDown={(event) => moveWithArrows(event, creature.id)}
              >
                {t("demo.character", { number: i + 1 })}
              </button>
            ))}
            {selected && (
              <>
                <p role="status">
                  {t("demo.position", {
                    number: selectedIndex + 1,
                    column: squareOf(selected.position[0]),
                    row: squareOf(selected.position[1]),
                  })}
                </p>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.darkvision > 0}
                    onChange={({ target }) => {
                      const darkvision = target.checked ? DARKVISION_RANGE : 0;
                      setWorld((current) => changeCharacter(current, selectedId, { darkvision }));
                    }}
                  />
                  {t("demo.darkvision", {
                    distance: formatDistance(DARKVISION_RANGE, i18n.language as Language),
                  })}
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={!selected.contributes}
                    onChange={({ target }) => {
                      const contributes = !target.checked;
                      setWorld((current) => changeCharacter(current, selectedId, { contributes }));
                    }}
                  />
                  {t("demo.blinded")}
                </label>
              </>
            )}
          </fieldset>

          <div className="demo-seed">
            <button type="button" onClick={createMap}>
              {t("demo.newMap")}
            </button>
            <span>{t("demo.seed", { seed })}</span>
          </div>
        </div>

        <div className="demo-map">
          <DemoMap
            world={world}
            viewer={viewer}
            selectedId={selectedId}
            timings={timings}
            onChange={setWorld}
            onSelect={setSelectedId}
          />
          <TimingsPanel timings={timings} />
        </div>
      </main>
    </div>
  );
}
