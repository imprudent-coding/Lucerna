import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createMapRenderer } from "../rendering/map-renderer.ts";
import { MapController, type MapSettings } from "./map-controller.ts";

/** The canvas with the map. Its tokens can be dragged and its doors clicked. */
export function DemoMap(settings: MapSettings) {
  const { t } = useTranslation();
  const space = useRef<HTMLDivElement>(null);
  const latest = useRef(settings);
  const controller = useRef<MapController>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    latest.current = settings;
    controller.current?.update(settings);
  }, [settings]);

  useEffect(() => {
    const element = space.current;
    if (!element) return;
    let unmounted = false;
    let observer: ResizeObserver | undefined;
    createMapRenderer()
      .then((renderer) => {
        if (unmounted) return renderer.dispose();
        controller.current = new MapController(renderer, latest.current);
        element.append(renderer.canvas);
        observer = new ResizeObserver(() => {
          controller.current?.resize(element.clientWidth, element.clientHeight);
        });
        observer.observe(element);
        controller.current.warmUp();
        setStatus("ready");
      })
      .catch((error: unknown) => {
        console.error(error);
        if (!unmounted) setStatus("failed");
      });
    return () => {
      unmounted = true;
      observer?.disconnect();
      controller.current?.dispose();
      controller.current = null;
    };
  }, []);

  return (
    <div ref={space} className="demo-canvas" role="group" aria-label={t("demo.map")}>
      {status !== "ready" && <p role="status">{t(`demo.${status}`)}</p>}
    </div>
  );
}
