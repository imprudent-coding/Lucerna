import type { Creature } from "@lucerna/schema";
import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { IconButton } from "../../components/buttons.tsx";
import { CloseIcon, Icon } from "../../components/icons.tsx";
import "../creatures/creatures.css";
import { Thumbnail } from "../creatures/Thumbnail.tsx";
import { COMBAT_PARTS } from "../extensions.ts";
import { useGm } from "../gm-context.ts";
import { isInside } from "../selection.ts";
import { useCombat } from "./combat-context.ts";
import { nextWithoutResult } from "./model.ts";
import { ResultField } from "./ResultField.tsx";
import { useReorder } from "./use-reorder.ts";

interface Asked {
  readonly id: string;
}

export function InitiativeList({
  asked,
  onAsk,
  onComplete,
  children,
}: {
  /** Whose result to type now. */
  asked: Asked | null;
  onAsk: (asked: Asked) => void;
  /** Nobody waits for a result any more. */
  onComplete: () => void;
  /** Under the order. What a move does is written over it. */
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { state, getState, creatures } = useGm();
  const { reorder, remove, describeEffects } = useCombat();
  const { initiative, turn } = state.session;
  const ids = initiative.map(({ creatureId }) => creatureId);
  const { moving, shown, list, grab, press, leave } = useReorder(ids, reorder);

  const find = (id: string, selector: string) =>
    [...(list.current?.children ?? [])]
      .find((row) => row instanceof HTMLElement && row.dataset.creature === id)
      ?.querySelector<HTMLElement>(selector);
  const findRow = useRef(find);
  useEffect(() => {
    findRow.current = find;
  });
  useEffect(() => {
    if (asked) findRow.current(asked.id, "input")?.focus();
  }, [asked]);
  const turnId = turn?.creatureId;
  useEffect(() => {
    // jsdom does not have it.
    if (turnId !== undefined)
      findRow.current(turnId, ".combat-row")?.scrollIntoView?.({ block: "nearest" });
  }, [turnId, turn?.round]);

  const selectedId = creatures.selectedIds.length === 1 ? creatures.selectedIds[0] : undefined;
  useEffect(() => {
    // Its palette takes some of the room of the order. jsdom does not have the function.
    if (selectedId !== undefined) findRow.current(selectedId, ".health")?.scrollIntoView?.({ block: "nearest" }); // prettier-ignore
  }, [selectedId]);

  const goOn = (id: string) => {
    const next = nextWithoutResult(getState().session.initiative, id);
    if (next === undefined) onComplete();
    else onAsk({ id: next });
  };
  const removeRow = async (id: string) => {
    const index = shown.indexOf(id);
    const neighbor = shown[index + 1] ?? shown[index - 1];
    if (!(await remove(id)) || neighbor === undefined) return;
    // Its button had the focus and is no longer there.
    if (document.activeElement === document.body || !document.activeElement) {
      findRow.current(neighbor, ".combat-remove")?.focus();
    }
  };

  if (ids.length === 0) return children;
  const movingName = moving && state.creatures.find(({ id }) => id === moving.id)?.name;
  const resultOf = new Map(initiative.map(({ creatureId, result }) => [creatureId, result]));
  const byId = new Map(state.creatures.map((creature) => [creature.id, creature]));
  return (
    <>
      <ol
        ref={list}
        className="combat-list"
        aria-label={t("gm.combat.order")}
        data-moving={moving !== null}
      >
        {shown.map((id) => {
          const creature = byId.get(id);
          return (
            creature && (
              <Row
                key={id}
                creature={creature}
                result={resultOf.get(id) ?? null}
                isTurn={id === turnId}
                isMoving={id === moving?.id}
                onNext={() => goOn(id)}
                onRemove={() => void removeRow(id)}
                handle={{
                  onPointerDown: (event) => grab(event, id),
                  onKeyDown: (event) => press(event, id),
                  onBlur: leave,
                }}
              />
            )
          );
        })}
      </ol>
      <div className="combat-end">
        {children}
        <p className="combat-moving" role="status">
          {moving && moving.by !== "sent" && (
            <>
              {t("gm.combat.place", {
                name: movingName,
                place: shown.indexOf(moving.id) + 1,
                count: shown.length,
              })}{" "}
              {describeEffects(shown)}
            </>
          )}
        </p>
      </div>
    </>
  );
}

type HandleProps = Pick<ComponentProps<"button">, "onPointerDown" | "onKeyDown" | "onBlur">;

function Row({
  creature,
  result,
  isTurn,
  isMoving,
  onNext,
  onRemove,
  handle,
}: {
  creature: Creature;
  result: number | null;
  isTurn: boolean;
  isMoving: boolean;
  onNext: () => void;
  onRemove: () => void;
  handle: HandleProps;
}) {
  const { t } = useTranslation();
  const { creatures, tokens, view } = useGm();
  const { knownIds } = useCombat();
  const { id, name, kind, appearances, activeAppearanceId } = creature;
  const isHidden = !knownIds.has(id);
  const isSelected = creatures.selectedIds.includes(id);
  const isOnly = isSelected && creatures.selectedIds.length === 1;
  const token = tokens.find((other) => other.creature.id === id);
  return (
    <li
      data-creature={id}
      data-turn={isTurn}
      data-moving={isMoving}
      aria-current={isTurn ? "step" : undefined}
    >
      <div className="combat-row">
        <button
          type="button"
          className="combat-handle"
          aria-label={t("gm.combat.move", { name })}
          aria-description={t("gm.combat.moveHelp")}
          aria-pressed={isMoving}
          {...handle}
        >
          <HandleIcon />
        </button>
        <ResultField creatureId={id} name={name} result={result} onNext={onNext} />
        <button
          type="button"
          className="combat-name"
          aria-pressed={isSelected}
          aria-description={isHidden ? t("gm.combat.hidden") : undefined}
          onClick={({ shiftKey }) => {
            if (shiftKey) return creatures.select(id, { isAdded: true });
            creatures.select(isOnly ? null : id);
            if (token && view && !isOnly && !isInside(token.position, view.visibleRect)) {
              view.centerOn(token.position, { animate: true });
            }
          }}
        >
          <Thumbnail
            imageId={appearances.find((look) => look.id === activeAppearanceId)?.imageId}
            name={name}
            kind={kind}
          />
          <span>{name}</span>
          {isHidden && (
            <span className="combat-hidden" title={t("gm.combat.hidden")} aria-hidden="true">
              <HiddenIcon />
            </span>
          )}
        </button>
        <IconButton
          className="combat-remove"
          label={t("gm.combat.remove", { name })}
          icon={<CloseIcon />}
          tooltipSide="bottom-left"
          onClick={onRemove}
        />
      </div>
      {COMBAT_PARTS.map((part) => part.Row && <part.Row key={part.id} creature={creature} />)}
    </li>
  );
}

const HandleIcon = () => (
  <Icon>
    <path d="M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01" strokeWidth="3" />
  </Icon>
);

const HiddenIcon = () => (
  <Icon>
    <path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM4 20L20 4" />
  </Icon>
);
