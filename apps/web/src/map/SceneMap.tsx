import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TableSnapshot } from "../backend/backend.ts";
import { createMapView, type MapView, type MapViewOptions } from "../rendering/map-view.ts";
import { useIsLightShown } from "./light-switch.ts";
import type { SceneModel } from "./map-model.ts";
import "./map.css";
import { SceneLight } from "./scene-light.ts";
import { useSpacePan } from "./use-space-pan.ts";

/** What can change while the map is shown. */
type Handlers = Pick<
  MapViewOptions,
  | "onClick"
  | "onDoubleClick"
  | "onContextMenu"
  | "onDrag"
  | "onPointerMove"
  | "onTokensMove"
  | "onCameraChange"
>;

/** A map view that fills its parent, and follows `model`. */
export function SceneMap({
  model,
  isInteractive,
  connection,
  onView,
  children,
  ...handlers
}: Handlers & {
  /** Null to keep the last one, even if the map was not ready to draw it. */
  model: SceneModel | null;
  /** It cannot change. */
  isInteractive: boolean;
  /** That of the table. When it returns, the images that failed are tried again at once. */
  connection?: TableSnapshot<unknown>["connection"];
  /** The view when it is ready, then null when it is disposed of. */
  onView?: (view: MapView | null) => void;
  /** Over the map. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const space = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<MapView | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed" | "imageFailed">("loading");

  const latest = useRef({ ...handlers, onView });
  useEffect(() => {
    latest.current = { ...handlers, onView };
  });

  useEffect(() => {
    const element = space.current;
    if (!element) return;
    let isGone = false;
    let created: MapView | undefined;
    // The players' screen says nothing in the console, where anyone can look.
    const log = (error: unknown) => {
      if (isInteractive) console.error(error);
    };
    createMapView(element, {
      isInteractive,
      onClick: (event) => latest.current.onClick?.(event),
      onDoubleClick: (event) => latest.current.onDoubleClick?.(event),
      onContextMenu: (event) => latest.current.onContextMenu?.(event),
      onDrag: (event) => latest.current.onDrag?.(event) ?? latest.current.onDrag !== undefined,
      onPointerMove: (pointer) => latest.current.onPointerMove?.(pointer),
      onTokensMove: (moves) => latest.current.onTokensMove?.(moves),
      onCameraChange: (camera) => latest.current.onCameraChange?.(camera),
      onImageLoading: () => setStatus("loading"),
      onImageShown: () => setStatus("ready"),
      onImageError: (error) => {
        log(error);
        setStatus("imageFailed");
      },
    }).then(
      (newView) => {
        if (isGone) return newView.dispose();
        created = newView;
        setView(newView);
        latest.current.onView?.(newView);
      },
      (error: unknown) => {
        log(error);
        if (!isGone) setStatus("failed");
      },
    );
    return () => {
      isGone = true;
      if (!created) return;
      latest.current.onView?.(null);
      created.dispose();
    };
  }, [isInteractive]);

  const isLightShown = useIsLightShown();
  const [light] = useState(() => new SceneLight());
  const last = useRef(model);
  useEffect(() => {
    if (model) last.current = model;
    if (!view || !last.current) return;
    const { litScene, ...shown } = last.current;
    if (!litScene) view.update(shown);
    else view.update({ ...shown, light: isLightShown ? light.update(litScene) : null });
  }, [view, model, isLightShown, light]);

  useEffect(() => {
    if (connection === "connected") view?.retryImages();
  }, [view, connection]);

  useSpacePan(view, isInteractive);

  return (
    <div className="scene-map">
      <div ref={space} className="scene-map-canvas" />
      {status !== "ready" && (
        <p className="scene-map-status" role="status">
          {t(`map.${status}`)}
        </p>
      )}
      {model?.litScene && (
        <p className="visually-hidden" role="status">
          {t(isLightShown ? "map.lightShown" : "map.lightHidden")}
        </p>
      )}
      {children}
    </div>
  );
}
