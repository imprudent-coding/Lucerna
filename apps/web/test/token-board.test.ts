import type { Point } from "@lucerna/engine";
import { describe, expect, test } from "vitest";
import type { MapModel, MapToken } from "../src/rendering/map-view.ts";
import { GLIDE_MS, TokenBoard, type Drop } from "../src/rendering/token-board.ts";

const LATER = GLIDE_MS * 10;

function token(id: string, position: Point, more: Partial<MapToken> = {}): MapToken {
  return {
    id,
    position,
    size: 1,
    image: null,
    name: id,
    color: "#ffffff",
    isDraggable: true,
    isSelected: false,
    isFocused: false,
    isHidden: false,
    ...more,
  };
}

function model(...tokens: MapToken[]): MapModel {
  return {
    image: { source: "map", width: 1000, height: 700 },
    grid: { size: 100, offsetX: 0, offsetY: 0, isShown: true },
    tokens,
  };
}

const boardOf = (...tokens: MapToken[]) => new TokenBoard(model(...tokens), () => true);

test("a dropped token snaps, and stays there when the model confirms", () => {
  const board = boardOf(token("a", [150, 150]));
  expect(board.startDrag("a", [160, 150], 0)).toBe(true);
  board.dragTo([370, 250]);
  expect(board.positions(0).get("a")).toEqual([360, 250]);
  expect(board.ghosts).toEqual(new Map([["a", [150, 150]]]));

  const drop = board.drop(false, 0);
  expect(drop?.moves).toEqual([{ id: "a", position: [350, 250] }]);
  expect(board.ghosts.size).toBe(0);
  board.update(model(token("a", [350, 250])), 0);
  expect(board.positions(LATER).get("a")).toEqual([350, 250]);
});

test("a token dropped without the grid stays where it is, inside the map", () => {
  const board = boardOf(token("a", [150, 150]));
  board.startDrag("a", [150, 150], 0);
  board.dragTo([333, -50]);
  expect(board.drop(true, 0)?.moves).toEqual([{ id: "a", position: [333, 50] }]);
});

test("a token returns if the next update does not confirm", () => {
  const board = boardOf(token("a", [150, 150]));
  board.startDrag("a", [150, 150], 0);
  board.dragTo([350, 250]);
  board.drop(false, 0);
  expect(board.positions(LATER).get("a")).toEqual([350, 250]);
  board.update(model(token("a", [150, 150])), LATER);
  expect(board.isMoving(LATER)).toBe(true);
  expect(board.positions(LATER).get("a")).toEqual([350, 250]);
  expect(board.positions(2 * LATER).get("a")).toEqual([150, 150]);
});

test("while an answer is awaited, other updates do not send the token back", () => {
  const board = boardOf(token("a", [150, 150]), token("b", [550, 550]));
  board.startDrag("a", [150, 150], 0);
  board.dragTo([350, 250]);
  const drop = board.drop(false, 0);
  if (!drop) throw new Error("nothing was dropped");
  drop.isAwaited = true;
  board.update(model(token("a", [150, 150]), token("b", [650, 550])), 0);
  expect(board.positions(LATER).get("a")).toEqual([350, 250]);
  expect(board.positions(LATER).get("b")).toEqual([650, 550]);
  board.giveBack(drop, LATER);
  expect(board.positions(2 * LATER).get("a")).toEqual([150, 150]);
});

test("a late refusal does not touch a confirmed move", () => {
  const board = boardOf(token("a", [150, 150]));
  board.startDrag("a", [150, 150], 0);
  board.dragTo([350, 250]);
  const drop = board.drop(false, 0);
  board.update(model(token("a", [350, 250])), 0);
  if (drop) board.giveBack(drop, 0);
  expect(board.positions(LATER).get("a")).toEqual([350, 250]);
});

test("an update during a drag keeps the drag", () => {
  const board = boardOf(token("a", [150, 150]), token("b", [550, 550]));
  board.startDrag("a", [150, 150], 0);
  board.dragTo([350, 250]);
  // Another token moves, and the dragged one too.
  board.update(model(token("a", [150, 250], { name: "new" }), token("b", [650, 550])), 0);
  expect(board.positions(LATER).get("a")).toEqual([350, 250]);
  expect(board.ghosts.get("a")).toEqual([150, 250]);
  board.dragTo([450, 250]);
  expect(board.drop(false, 0)?.moves).toEqual([{ id: "a", position: [450, 250] }]);
});

test("a drag ends if its token goes away, cannot be dragged or the map changes", () => {
  const start = () => {
    const board = boardOf(token("a", [150, 150]));
    board.startDrag("a", [150, 150], 0);
    board.dragTo([350, 250]);
    return board;
  };
  const gone = start();
  gone.update(model(), 0);
  expect(gone.drop(false, 0)).toBeNull();

  const fixed = start();
  fixed.update(model(token("a", [150, 150], { isDraggable: false })), 0);
  expect(fixed.drop(false, 0)).toBeNull();
  expect(fixed.positions(LATER).get("a")).toEqual([150, 150]);

  const moved = start();
  const next = model(token("a", [450, 450]));
  moved.update({ ...next, image: { ...next.image, source: "other" } }, 0);
  expect(moved.drop(false, 0)).toBeNull();
  expect(moved.positions(0).get("a")).toEqual([450, 450]);
});

test("selected tokens move together and keep their places at the border", () => {
  const selected = { isSelected: true };
  const board = boardOf(
    token("a", [150, 150], selected),
    token("b", [350, 150], selected),
    token("big", [200, 500], { ...selected, size: 2 }),
    token("fixed", [550, 150], { ...selected, isDraggable: false }),
    token("other", [650, 150]),
  );
  board.startDrag("a", [150, 150], 0);
  board.dragTo([2000, 160]);
  const positions = board.positions(0);
  expect(positions.get("a")).toEqual([750, 160]);
  expect(positions.get("b")).toEqual([950, 160]);
  const moves = board.drop(false, 0)?.moves ?? [];
  expect(Object.fromEntries(moves.map(({ id, position }) => [id, position]))).toEqual({
    a: [750, 150],
    b: [950, 150],
    big: [800, 500],
  });
});

test("a token that is not selected moves alone", () => {
  const board = boardOf(token("a", [150, 150]), token("b", [350, 150], { isSelected: true }));
  board.startDrag("a", [150, 150], 0);
  expect([...board.ghosts.keys()]).toEqual(["a"]);
});

test("a token dropped in its square or cancelled goes back without a move", () => {
  const board = boardOf(token("a", [150, 150]));
  board.startDrag("a", [150, 150], 0);
  board.dragTo([180, 140]);
  expect(board.drop(false, 0)).toBeNull();
  expect(board.positions(LATER).get("a")).toEqual([150, 150]);

  board.startDrag("a", [150, 150], LATER);
  board.dragTo([500, 500]);
  expect(board.cancelDrag(LATER)).toBe(true);
  expect(board.cancelDrag(LATER)).toBe(false);
  expect(board.positions(2 * LATER).get("a")).toEqual([150, 150]);
});

test("moves from outside are animated, unless motion is reduced", () => {
  const next = model(token("a", [550, 150]));
  const board = boardOf(token("a", [150, 150]));
  board.update(next, 1000);
  const [x = 0] = board.positions(1000 + GLIDE_MS / 2).get("a") ?? [];
  expect(x).toBeGreaterThan(150);
  expect(x).toBeLessThan(550);
  expect(board.isMoving(1000 + GLIDE_MS)).toBe(false);

  const still = new TokenBoard(model(token("a", [150, 150])), () => false);
  still.update(next, 1000);
  expect(still.positions(1000).get("a")).toEqual([550, 150]);
});

test("the token on top is hit, and small ones are above the large ones", () => {
  const board = boardOf(
    token("small", [250, 250]),
    token("large", [300, 300], { size: 4 }),
    token("twin", [250, 250]),
  );
  expect(board.tokenAt([250, 250], 0)?.id).toBe("twin");
  expect(board.tokenAt([400, 400], 0)?.id).toBe("large");
  // Tokens are round.
  expect(board.tokenAt([110, 110], 0)).toBeNull();
});

describe("a token moved again while its last move is pending", () => {
  const A: Point = [150, 150];
  const B: Point = [350, 250];
  const C: Point = [550, 350];

  function move(board: TokenBoard, from: Point, to: Point, isAwaited = true): Drop {
    board.startDrag("a", from, LATER);
    board.dragTo(to);
    const drop = board.drop(false, LATER);
    if (!drop) throw new Error("nothing was dropped");
    drop.isAwaited = isAwaited;
    return drop;
  }
  const show = (board: TokenBoard, position: Point) => {
    board.update(model(token("a", position)), LATER);
  };
  const place = (board: TokenBoard) => board.positions(2 * LATER).get("a");

  test("can go back to where the model still has it", () => {
    const board = boardOf(token("a", A));
    move(board, A, B);
    expect(move(board, B, A).moves).toEqual([{ id: "a", position: A }]);
    show(board, B);
    expect(place(board)).toEqual(A);
    show(board, A);
    expect(place(board)).toEqual(A);
    show(board, C);
    expect(place(board)).toEqual(C);
  });

  test("sends nothing if it is dropped where it waits", () => {
    const board = boardOf(token("a", A));
    move(board, A, B);
    board.startDrag("a", B, LATER);
    board.dragTo([360, 260]);
    expect(board.drop(false, LATER)).toBeNull();
    expect(place(board)).toEqual(B);
  });

  test.each([true, false])("stays when the first move is confirmed (awaited: %s)", (isAwaited) => {
    const board = boardOf(token("a", A));
    move(board, A, B, isAwaited);
    move(board, B, C, isAwaited);
    show(board, B);
    expect(place(board)).toEqual(C);
    show(board, C);
    show(board, A);
    expect(place(board)).toEqual(A);
  });

  test("returns to the last confirmed position if the last move is refused", () => {
    const board = boardOf(token("a", A));
    move(board, A, B);
    const last = move(board, B, C);
    show(board, B);
    board.giveBack(last, LATER);
    expect(place(board)).toEqual(B);
  });

  test("stays if only the first move is refused", () => {
    const board = boardOf(token("a", A));
    const first = move(board, A, B);
    move(board, B, C);
    board.giveBack(first, LATER);
    expect(place(board)).toEqual(C);
    show(board, C);
    expect(place(board)).toEqual(C);
  });

  test("the answers can arrive in another order", () => {
    const accepted = boardOf(token("a", A));
    move(accepted, A, B);
    move(accepted, B, C).isAwaited = false;
    // The first move has no answer yet, so an update about something else decides nothing.
    show(accepted, A);
    expect(place(accepted)).toEqual(C);
    show(accepted, B);
    show(accepted, C);
    expect(place(accepted)).toEqual(C);

    const refused = boardOf(token("a", A));
    move(refused, A, B);
    refused.giveBack(move(refused, B, C), LATER);
    expect(place(refused)).toEqual(A);
    show(refused, B);
    expect(place(refused)).toEqual(B);
  });

  test("passes twice through the same square", () => {
    const board = boardOf(token("a", A));
    move(board, A, B);
    move(board, B, C);
    move(board, C, B);
    for (const position of [B, C, B]) {
      show(board, position);
      expect(place(board)).toEqual(B);
    }
  });

  test("a position from outside wins when the last move is settled", () => {
    const outside: Point = [850, 650];
    const board = boardOf(token("a", A));
    move(board, A, B);
    const last = move(board, B, C);
    show(board, outside);
    expect(place(board)).toEqual(C);
    board.giveBack(last, LATER);
    expect(place(board)).toEqual(outside);
  });
});
