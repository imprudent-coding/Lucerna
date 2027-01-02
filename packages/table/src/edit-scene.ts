import { crossesItself } from "@lucerna/engine";
import {
  isOnWall,
  listSegments,
  type Changes,
  type Command,
  type Opening,
  type Scene,
  type TableState,
  type Wall,
} from "@lucerna/schema";
import type { Element, Geometry } from "./editing/geometry.ts";
import { fingerprint } from "./fingerprint.ts";
import { Refusal } from "./refusal.ts";
import { findScene } from "./scenes.ts";

export type SceneEdit = Omit<Extract<Command, { type: "edit_scene" }>, "requestId">;
type Put = SceneEdit["put"][number];
type EditedScene = Geometry & Pick<Scene, "id" | "ambientLight">;

const LISTS = { wall: "walls", opening: "openings", light: "lights", zone: "zones" } as const;
const KINDS = Object.keys(LISTS) as (keyof typeof LISTS)[];

/** One action of the editor, and what takes it back. */
export interface Step {
  edit: SceneEdit;
  undo: SceneEdit;
}

/**
 * The step from a scene to the same one after the editor changed it, or nothing if they do not differ.
 * It looks at walls, openings, lights, zones and ambient light.
 */
export function makeStep(before: EditedScene, after: EditedScene): Step | undefined {
  const edit = compare(before, after);
  if (edit.remove.length + edit.put.length === 0 && !edit.ambientLight) return undefined;
  const undo = compare(after, before);
  const tolerated = toleratedIn(undo, after, before);
  return { edit, undo: tolerated.length > 0 ? { ...undo, tolerated } : undo };
}

function compare(before: EditedScene, after: EditedScene): SceneEdit {
  const remove: SceneEdit["remove"] = [];
  const put: Put[] = [];
  for (const kind of KINDS) {
    const old = new Map<string, Element>(before[LISTS[kind]].map((item) => [item.id, item]));
    for (const [index, element] of after[LISTS[kind]].entries()) {
      const previous = old.get(element.id);
      old.delete(element.id);
      if (previous === element) continue;
      const print = previous && fingerprint(previous);
      if (print === fingerprint(element)) continue;
      if (print !== undefined) remove.push({ id: element.id, fingerprint: print });
      put.push({ kind, index, element } as Put);
    }
    for (const element of old.values()) {
      remove.push({ id: element.id, fingerprint: fingerprint(element) });
    }
  }
  const ambientLight = { before: before.ambientLight, after: after.ambientLight };
  const isLit = ambientLight.before !== ambientLight.after;
  return { type: "edit_scene", sceneId: before.id, remove, put, ...(isLit && { ambientLight }) };
}

/** What the scene `after` has that a new edit could not make, as it was stored or imported so. */
function toleratedIn({ put, remove }: SceneEdit, before: EditedScene, after: EditedScene) {
  const zones = put.flatMap(({ kind, element }) =>
    kind === "zone" && crossesItself(element.polygon) ? element.id : [],
  );
  return [...zones, ...findLoosened(before, after, { put, remove }).map(({ id }) => id)];
}

/** The openings that an edit leaves off the walls, and that were not so before. */
function findLoosened(
  before: Pick<Geometry, "walls" | "openings">,
  after: Pick<Geometry, "walls" | "openings">,
  { put, remove }: Pick<SceneEdit, "put" | "remove">,
): Opening[] {
  const removed = new Set(remove.map(({ id }) => id));
  const isConcerned =
    put.some(({ kind }) => kind === "wall" || kind === "opening") ||
    before.walls.some(({ id }) => removed.has(id));
  if (!isConcerned) return [];
  const segments = listSegments(after.walls);
  const loose = after.openings.filter((opening) => !isOnWall(opening, segments));
  if (loose.length === 0) return [];
  const old = new Map(before.openings.map((opening) => [opening.id, opening]));
  const oldSegments = listSegments(before.walls);
  return loose.filter(({ id }) => {
    const previous = old.get(id);
    return !previous || isOnWall(previous, oldSegments);
  });
}

function refuse(
  reason: "changed_elsewhere" | "zone_crosses_itself" | "opening_off_wall",
  id?: string,
): Refusal {
  // prettier-ignore
  const params = id === undefined ? { reason } : { reason, id };
  return new Refusal({ code: "not_applicable", params });
}

function elementsById({ walls, openings, lights, zones }: Geometry): Map<string, Element> {
  const elements: Element[] = [...walls, ...openings, ...lights, ...zones];
  return new Map(elements.map((element) => [element.id, element]));
}

/** Whether the scene is already as the edit leaves it, for when its answer was lost. */
export function isDone(scene: EditedScene, { remove, put, ambientLight }: SceneEdit): boolean {
  const current = elementsById(scene);
  const wanted = new Set(put.map(({ element }) => element.id));
  return (
    (!ambientLight || ambientLight.after === scene.ambientLight) &&
    remove.every(({ id }) => wanted.has(id) || !current.has(id)) &&
    put.every(({ element }) => {
      const found = current.get(element.id);
      return found !== undefined && fingerprint(found) === fingerprint(element);
    })
  );
}

/** Applies an edit to the scene. What is not in the edit stays, whoever put it there. */
export function editScene(state: TableState, edit: SceneEdit): Changes {
  const scene = findScene(state, edit.sceneId);
  const { remove, put, ambientLight } = edit;
  const tolerated = new Set(edit.tolerated);
  if (ambientLight && ambientLight.before !== scene.ambientLight) throw refuse("changed_elsewhere");

  const current = elementsById(scene);
  const removed = new Set<string>();
  for (const { id, fingerprint: seen } of remove) {
    const element = current.get(id);
    if (!element || fingerprint(element) !== seen) throw refuse("changed_elsewhere", id);
    removed.add(id);
  }
  for (const { kind, element } of put) {
    if (current.has(element.id) && !removed.has(element.id)) {
      throw refuse("changed_elsewhere", element.id);
    }
    if (kind === "zone" && !tolerated.has(element.id) && crossesItself(element.polygon)) {
      throw refuse("zone_crosses_itself", element.id);
    }
  }

  const replace = <Item extends Element>(list: readonly Item[], kind: Put["kind"]): Item[] => {
    const items = new Map(put.filter((item) => item.kind === kind).map((item) => [item.element.id, item])); // prettier-ignore
    const next = list.flatMap((old) => {
      const item = items.get(old.id);
      items.delete(old.id);
      if (item) return item.element as Item;
      return removed.has(old.id) ? [] : old;
    });
    for (const { index, element } of [...items.values()].sort((a, b) => a.index - b.index)) {
      next.splice(index, 0, element as Item);
    }
    return next;
  };
  const next: Scene = {
    ...scene,
    ambientLight: ambientLight?.after ?? scene.ambientLight,
    walls: replace<Wall>(scene.walls, "wall"),
    openings: replace<Opening>(scene.openings, "opening"),
    lights: replace(scene.lights, "light"),
    zones: replace(scene.zones, "zone"),
  };
  const loosened = findLoosened(scene, next, edit).find(({ id }) => !tolerated.has(id));
  if (loosened) throw refuse("opening_off_wall", loosened.id);
  return { scenes: [next] };
}
