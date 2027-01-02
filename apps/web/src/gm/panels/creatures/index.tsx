import { MAX_COMBATANTS, type Creature, type MonsterTemplate } from "@lucerna/schema";
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { Button, IconButton } from "../../../components/buttons.tsx";
import { TextField } from "../../../components/fields.tsx";
import { Icon } from "../../../components/icons.tsx";
import { MenuButton } from "../../../components/menu.tsx";
import type { SceneToken } from "../../../map/map-model.ts";
import { searchByName } from "../../creatures/model.ts";
import "../../creatures/creatures.css";
import { Thumbnail } from "../../creatures/Thumbnail.tsx";
import type { NewKind } from "../../creatures/use-creatures.ts";
import type { GmPanel } from "../../extensions.ts";
import { useGm } from "../../gm-context.ts";
import { isInside } from "../../selection.ts";

/** How far the pointer goes before a press becomes a drag, in pixels. */
const DRAG_DISTANCE = 6;

/** All the creatures of the campaign, and which of them are on this map. */
function CreaturesPanel() {
  const { t, i18n } = useTranslation();
  const { state, scene, tokens } = useGm();
  const [search, setSearch] = useState("");
  const find = <Item extends { readonly name: string }>(items: readonly Item[]) =>
    searchByName(items, search, i18n.language);

  const tokenOf = new Map(tokens.map((token) => [token.creature.id, token]));
  const creatures = find(state.creatures);
  const templates = find(state.monsterTemplates);
  const isSearching = search.trim() !== "";
  const row = (creature: Creature) => (
    <CreatureRow key={creature.id} creature={creature} token={tokenOf.get(creature.id)} />
  );
  const sections = [
    ...(["character", "monster"] as const).map((kind) => {
      const own = creatures.filter((creature) => creature.kind === kind);
      const absent = own.filter(({ id }) => !tokenOf.has(id)).map(({ id }) => id);
      return { kind, rows: own.map(row), absent: scene ? absent : [] };
    }),
    {
      kind: "monster_template" as const,
      rows: templates.map((template) => <TemplateRow key={template.id} template={template} />),
      absent: [],
    },
  ];

  return (
    <div className="creatures">
      <TextField
        label={t("gm.creatures.search")}
        type="search"
        value={search}
        onChange={setSearch}
        autoComplete="off"
      />
      <p className="gm-panel-help">
        {t(
          !scene
            ? "gm.creatures.helpWithoutScene"
            : state.creatures.length === 0
              ? "gm.creatures.helpWithoutCreatures"
              : "gm.creatures.help",
        )}
      </p>
      {sections.map(
        ({ kind, rows, absent }) =>
          (rows.length > 0 || !isSearching) && (
            <Section key={kind} kind={kind} count={rows.length} absent={absent}>
              {rows}
            </Section>
          ),
      )}
      <p role="status" className="creatures-none">
        {isSearching &&
          creatures.length + templates.length === 0 &&
          t("gm.creatures.notFound", { search: search.trim() })}
      </p>
    </div>
  );
}

function Section({
  kind,
  count,
  absent,
  children,
}: {
  kind: NewKind;
  count: number;
  /** Those that can still be placed. */
  absent: readonly string[];
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { creatures } = useGm();
  const title = t(`gm.creatures.kinds.${kind}`);
  // No more in one command. Then the button offers the others.
  const next = absent.slice(0, MAX_COMBATANTS);
  return (
    <section aria-label={title}>
      <div className="creatures-head">
        <h2>{title}</h2>
        <Button
          aria-label={t(`gm.creatures.new.${kind}`)}
          onClick={() => creatures.openDialog({ action: "create", kind })}
        >
          <span aria-hidden="true">+</span> {t("gm.creatures.add")}
        </Button>
      </div>
      {count === 0 ? (
        <p className="gm-panel-help">{t(`gm.creatures.empty.${kind}`)}</p>
      ) : (
        <ul className="gm-list">{children}</ul>
      )}
      {absent.length > 1 && (
        <Button className="creatures-all" onClick={() => creatures.place(next)}>
          {next.length < absent.length
            ? t("gm.creatures.placeSome", { placed: next.length, total: absent.length })
            : t("gm.creatures.placeAll", { count: absent.length })}
        </Button>
      )}
    </section>
  );
}

function CreatureRow({ creature, token }: { creature: Creature; token: SceneToken | undefined }) {
  const { t } = useTranslation();
  const { scene, view, send, creatures, openTokenMenu } = useGm();
  const { id, name, kind, appearances, activeAppearanceId } = creature;
  const isSelected = creatures.selectedIds.includes(id);
  const isOnly = isSelected && creatures.selectedIds.length === 1;
  const canPlace = scene !== undefined && !token;
  const element = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // jsdom does not have it.
    if (isOnly) element.current?.scrollIntoView?.({ block: "nearest" });
  }, [isOnly]);

  const choose = ({ shiftKey }: MouseEvent) => {
    if (shiftKey) return creatures.select(id, { isAdded: true });
    creatures.select(isOnly ? null : id);
    if (!token || !view || isOnly) return;
    if (!isInside(token.position, view.visibleRect))
      view.centerOn(token.position, { animate: true });
  };
  const duplicate = async () => {
    const answer = await send({ type: "duplicate_creature", creatureId: id });
    const [copy] = answer.ok ? answer.value.createdIds : [];
    if (copy !== undefined) creatures.select(copy);
  };
  const press = useDragStart(() => creatures.place([id], { isDragged: true }));
  const place = token ? t(token.isHidden ? "gm.tokens.hidden" : "gm.creatures.onMap") : undefined;
  const open = (action: "edit" | "appearances" | "delete") => () =>
    creatures.openDialog({ action, id });

  return (
    <li ref={element} className="creatures-item">
      <button
        type="button"
        aria-pressed={isSelected}
        aria-description={place}
        className={canPlace ? "creatures-draggable" : undefined}
        onPointerDown={canPlace ? press : undefined}
        onClick={choose}
        onContextMenu={(event) => {
          if (!token) return;
          event.preventDefault();
          openTokenMenu(token.id, [event.clientX, event.clientY]);
        }}
      >
        <Thumbnail
          imageId={appearances.find((look) => look.id === activeAppearanceId)?.imageId}
          name={name}
          kind={kind}
        />
        <span className="creatures-name">{name}</span>
        {token && (
          <span className="creatures-badge" data-hidden={token.isHidden} aria-hidden="true">
            {place}
          </span>
        )}
      </button>
      {canPlace && (
        <IconButton
          label={t("gm.creatures.place", { name })}
          icon={<PlaceIcon />}
          tooltipSide="bottom-left"
          onClick={() => creatures.place([id])}
        />
      )}
      <MenuButton
        label={t("common.actionsFor", { name })}
        isFloating
        items={[
          { label: t("gm.creatures.edit"), onSelect: open("edit") },
          { label: t("gm.creatures.appearances"), onSelect: open("appearances") },
          { label: t("gm.creatures.duplicate"), onSelect: () => void duplicate() },
          { label: t("gm.creatures.delete"), isDangerous: true, onSelect: open("delete") },
        ]}
      >
        <span aria-hidden="true">⋯</span>
      </MenuButton>
    </li>
  );
}

function TemplateRow({ template }: { template: MonsterTemplate }) {
  const { t } = useTranslation();
  const { send, creatures } = useGm();
  const { id, name, appearances, defaultAppearanceId } = template;
  const open = (action: "edit" | "appearances" | "delete" | "addSeveral") => () =>
    creatures.openDialog({ action, id });
  return (
    <li className="creatures-item">
      <div className="creatures-template">
        <Thumbnail
          imageId={appearances.find((look) => look.id === defaultAppearanceId)?.imageId}
          name={name}
          kind="monster"
        />
        <span className="creatures-name">{name}</span>
      </div>
      <Button aria-label={t("gm.creatures.addSeveralTitle", { name })} onClick={open("addSeveral")}>
        {t("gm.creatures.addSeveral")}
      </Button>
      <MenuButton
        label={t("common.actionsFor", { name })}
        isFloating
        items={[
          { label: t("gm.creatures.edit"), onSelect: open("edit") },
          { label: t("gm.creatures.appearances"), onSelect: open("appearances") },
          {
            label: t("gm.creatures.duplicate"),
            onSelect: () => void send({ type: "duplicate_monster_template", templateId: id }),
          },
          { label: t("gm.creatures.delete"), isDangerous: true, onSelect: open("delete") },
        ]}
      >
        <span aria-hidden="true">⋯</span>
      </MenuButton>
    </li>
  );
}

/** With a finger a drag scrolls the list: there is the button to place. */
function useDragStart(start: () => void) {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return (event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    const { clientX, clientY } = event;
    const listeners = new AbortController();
    const { signal } = listeners;
    const end = () => listeners.abort();
    stop.current = end;
    window.addEventListener(
      "pointermove",
      (move) => {
        if (Math.hypot(move.clientX - clientX, move.clientY - clientY) < DRAG_DISTANCE) return;
        end();
        start();
      },
      { signal },
    );
    window.addEventListener("pointerup", end, { signal });
    window.addEventListener("pointercancel", end, { signal });
  };
}

const PlaceIcon = () => (
  <Icon>
    <path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0113 0c0 5-6.5 11-6.5 11zM12 7v6M9 10h6" />
  </Icon>
);

export default {
  id: "creatures",
  order: 10,
  name: (t) => t("gm.creatures.title"),
  Content: CreaturesPanel,
} satisfies GmPanel;
