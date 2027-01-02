import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/buttons.tsx";
import { useGm } from "../gm-context.ts";
import { MODES } from "./modes.tsx";

export const WATCH_KEY = "Y";
const FREEZE_KEY = MODES.find(({ id }) => id === "frozen")?.key;

/** `frozen` is a screen that had no map to keep. */
const FROZEN_HELP = {
  table: "gm.vision.frozenHelp",
  curtain: "gm.vision.frozenCurtain",
  frozen: "gm.vision.frozenPaused",
} as const;

/**
 * Between the top bar and the map: what the GM must not forget about the players' screen. It is empty most of the time,
 * but always there, as screen readers only follow regions that they already know.
 */
export function VisionNotes() {
  const { t } = useTranslation();
  const { send, vision } = useGm();
  const { isWatching, watch, isFrozen, lastMode, view, note } = vision;
  const resume = () => void send({ type: "set_vision_mode", visionMode: lastMode });
  return (
    <div className="vision-notes" role="status">
      {isWatching && (
        <Row kind="watching">
          <p>
            <strong>{t("gm.vision.watching")}</strong> {t("gm.vision.watchingHelp")}
          </p>
          <Button kind="primary" aria-keyshortcuts={WATCH_KEY} onClick={() => watch(false)}>
            {t("gm.vision.backToMap")}
          </Button>
        </Row>
      )}
      {isFrozen && (
        <Row kind="frozen">
          <p>
            <strong>{t("gm.vision.frozen")}</strong> {t(FROZEN_HELP[view?.stage ?? "table"])}
          </p>
          <Button kind="primary" aria-keyshortcuts={FREEZE_KEY} onClick={resume}>
            {t("gm.vision.unfreeze")}
          </Button>
        </Row>
      )}
      {note && (
        <Row kind="warning">
          <p>
            {note.id === "blind"
              ? t("gm.vision.notes.blind", { count: note.names.length, names: note.names })
              : t(`gm.vision.notes.${note.id}`)}
          </p>
        </Row>
      )}
    </div>
  );
}

const Row = ({ kind, children }: { kind: string; children: ReactNode }) => (
  <div className="vision-note" data-kind={kind}>
    {children}
  </div>
);
