import type { Point } from "@lucerna/engine";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import "../demo/demo.css";
import { LanguageSwitch } from "../LanguageSwitch.tsx";
import { createMapView, type MapView } from "../rendering/map-view.ts";
import { snapToken, squareAt } from "../rendering/squares.ts";
import { drawMapImage } from "./map-image.ts";
import { createSample, type SampleToken } from "./sample.ts";

const ARROWS: Partial<Record<string, Point>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
/** How far an arrow key moves the view, in pixels of the page. */
const PAN_STEP = 80;
const ANIMATED = { animate: true };

/** A generated map with tokens that can be moved. */
export default function MapPage() {
  const { t } = useTranslation();
  const helpId = useId();
  const space = useRef<HTMLDivElement>(null);
  const [sample] = useState(createSample);
  const [tokens, setTokens] = useState<readonly SampleToken[]>(sample.tokens);
  const [selectedId, setSelectedId] = useState<string>("fighter");
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [image, setImage] = useState<Blob | null>(null);
  const [view, setView] = useState<MapView | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const { scene } = sample;

  useEffect(() => {
    const element = space.current;
    if (!element) return;
    let unmounted = false;
    let created: MapView | undefined;
    const fail = (error: unknown) => {
      console.error(error);
      if (!unmounted) setStatus("failed");
    };
    drawMapImage(scene).then((blob) => {
      if (!unmounted) setImage(blob);
    }, fail);
    createMapView(element, {
      isInteractive: true,
      onClick: ({ tokenId }) => {
        if (tokenId !== null) setSelectedId(tokenId);
      },
      onTokensMove: (moves) => {
        const positions = new Map(moves.map(({ id, position }) => [id, position]));
        setTokens((current) =>
          current.map((token) => ({
            ...token,
            position: positions.get(token.id) ?? token.position,
          })),
        );
        if (moves[0]) setSelectedId(moves[0].id);
      },
      onImageShown: () => setStatus("ready"),
      onImageError: fail,
    }).then((newView) => {
      if (unmounted) return newView.dispose();
      created = newView;
      setView(newView);
    }, fail);
    return () => {
      unmounted = true;
      created?.dispose();
    };
  }, [scene]);

  useEffect(() => {
    if (!view || !image) return;
    view.update({
      image: { ...scene.image, source: image },
      grid: { ...scene.grid, isShown: true },
      tokens: tokens.map((token) => ({
        ...token,
        name: t(`preview.tokens.${token.id}`),
        image: null,
        isDraggable: true,
        isSelected: token.id === selectedId,
        isFocused: token.id === focusedId,
        isHidden: false,
      })),
    });
  }, [view, image, scene, tokens, selectedId, focusedId, t]);

  const moveWithArrows = (event: KeyboardEvent, token: SampleToken) => {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const [x, y] = token.position;
    const { size } = scene.grid;
    const target: Point = [x + arrow[0] * size, y + arrow[1] * size];
    const position = snapToken(target, token.size, scene.image, scene.grid);
    setSelectedId(token.id);
    setTokens((current) =>
      current.map((other) => (other.id === token.id ? { ...other, position } : other)),
    );
    if (view && !isInside(position, view.visibleRect)) view.centerOn(position, ANIMATED);
  };

  const panWithArrows = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    view?.panBy(arrow[0] * PAN_STEP, arrow[1] * PAN_STEP);
  };

  /** The top left square that the token covers. */
  const squareOf = ({ position: [x, y], size }: SampleToken) => {
    const toFirst = ((size - 1) / 2) * scene.grid.size;
    return squareAt([x - toFirst, y - toFirst], scene.image, scene.grid);
  };
  const selected = tokens.find(({ id }) => id === selectedId);
  const selectedSquare = selected && squareOf(selected);

  return (
    <div className="demo">
      <header>
        <a href={import.meta.env.BASE_URL}>{t("demo.back")}</a>
        <LanguageSwitch />
      </header>
      <main>
        <div className="demo-controls">
          <h1>{t("preview.map.title")}</h1>
          <p>{t("preview.map.help")}</p>
          <fieldset aria-describedby={helpId}>
            <legend>{t("preview.map.tokens")}</legend>
            <p id={helpId}>{t("preview.map.tokensHelp")}</p>
            {tokens.map((token) => (
              <button
                key={token.id}
                type="button"
                aria-pressed={token.id === selectedId}
                style={{ borderInlineStartColor: token.color }}
                onClick={() => setSelectedId(token.id)}
                onFocus={() => setFocusedId(token.id)}
                onBlur={() => setFocusedId(null)}
                onKeyDown={(event) => moveWithArrows(event, token)}
              >
                {t(`preview.tokens.${token.id}`)}
              </button>
            ))}
            {selected && selectedSquare && (
              <p role="status">
                {t("preview.map.position", {
                  name: t(`preview.tokens.${selected.id}`),
                  column: selectedSquare.column + 1,
                  row: selectedSquare.row + 1,
                })}
              </p>
            )}
          </fieldset>
          <div className="preview-zoom" role="group" aria-label={t("preview.map.view")}>
            <button type="button" onClick={() => view?.zoomIn(ANIMATED)}>
              {t("preview.map.zoomIn")}
            </button>
            <button type="button" onClick={() => view?.zoomOut(ANIMATED)}>
              {t("preview.map.zoomOut")}
            </button>
            <button type="button" onClick={() => view?.fit(ANIMATED)}>
              {t("preview.map.fit")}
            </button>
          </div>
        </div>
        <div className="demo-map">
          <div
            ref={space}
            className="demo-canvas"
            role="group"
            tabIndex={0}
            aria-label={t("demo.map")}
            onKeyDown={panWithArrows}
          >
            {status !== "ready" && <p role="status">{t(`demo.${status}`)}</p>}
          </div>
        </div>
      </main>
    </div>
  );
}

function isInside(
  [x, y]: Point,
  rect: { x: number; y: number; width: number; height: number },
): boolean {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}
