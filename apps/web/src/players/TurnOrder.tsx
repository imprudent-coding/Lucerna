import type { PlayersView } from "@lucerna/schema";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PlayersTable } from "../backend/backend.ts";
import { Picture } from "../gm/creatures/Thumbnail.tsx";
import { toInitials } from "../rendering/initials.ts";
import "./turn-order.css";

/** More rows would be too small to read from a distance. */
const MAX_ROWS = 15;
/** Who has just acted, over the one whose turn it is. */
const ROWS_BEFORE = 2;

/** The map, with the turn order beside it during a combat, so that nothing of the map is covered. */
export function WithTurnOrder({
  view,
  findImage,
  children,
}: {
  view: PlayersView;
  findImage: PlayersTable["imageSource"];
  children: ReactNode;
}) {
  // While the screen is frozen, the order stays as it was with the map.
  const [last, setLast] = useState(view);
  if (view !== last && view.stage !== "frozen") setLast(view);
  const shown = view.stage === "frozen" ? last : view;
  return (
    <div className="with-turn-order">
      {shown.stage === "table" && <TurnOrder view={shown} findImage={findImage} />}
      <div className="beside-turn-order">{children}</div>
    </div>
  );
}

function TurnOrder({
  view: { initiative, turn, creatures },
  findImage,
}: {
  view: Extract<PlayersView, { stage: "table" }>;
  findImage: PlayersTable["imageSource"];
}) {
  const { t } = useTranslation();
  if (!turn) return null;
  const current = initiative.indexOf(turn.creatureId);
  const first = Math.max(0, Math.min(current - ROWS_BEFORE, initiative.length - MAX_ROWS));
  const rows = initiative.slice(first, first + MAX_ROWS);
  const after = initiative.length - first - rows.length;
  return (
    <section
      className="turn-order"
      aria-label={t("players.turnOrder")}
      style={{ "--rows": Math.max(rows.length, 8) } as React.CSSProperties}
    >
      <h1>{t("players.round", { round: turn.round })}</h1>
      <p className="turn-order-more">{first > 0 && t("players.othersBefore", { count: first })}</p>
      <ol start={first + 1}>
        {rows.map((id) => {
          const creature = creatures.find((other) => other.id === id);
          if (!creature) return null;
          const { name, kind, imageId } = creature;
          const source = imageId === undefined ? undefined : findImage(imageId);
          return (
            <li
              key={id}
              data-kind={kind}
              aria-current={id === turn.creatureId ? "step" : undefined}
            >
              <span className="turn-order-picture" aria-hidden="true">
                {toInitials(name)}
                {source !== undefined && <Picture key={imageId} source={source} />}
              </span>
              <Name name={name} />
            </li>
          );
        })}
      </ol>
      <p className="turn-order-more">{after > 0 && t("players.othersAfter", { count: after })}</p>
    </section>
  );
}

/** A long name is cut before its number, which tells one monster from another. */
function Name({ name }: { name: string }) {
  const [, start, number] = /^(.*\S\s+)(\S{0,3}\d{1,4})$/.exec(name) ?? [];
  return (
    <span className="turn-order-name">
      <span>{start ?? name}</span>
      {number !== undefined && <b>{number}</b>}
    </span>
  );
}
