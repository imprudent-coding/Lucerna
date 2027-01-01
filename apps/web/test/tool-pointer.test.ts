// @vitest-environment jsdom
import type { Point } from "@lucerna/engine";
import { beforeEach, expect, test, vi } from "vitest";
import { ToolPointer, type MapDragEvent, type MapPointer } from "../src/rendering/tool-pointer.ts";

let scale = 1;
let pointer: ToolPointer;
const onDrag = vi.fn<(event: MapDragEvent) => boolean>();
const onPointerMove = vi.fn<(pointer: MapPointer | null) => void>();

beforeEach(() => {
  vi.resetAllMocks();
  onDrag.mockReturnValue(true);
  scale = 1;
  pointer = new ToolPointer({
    toMap: ([x, y]: Point) => [x / scale, y / scale],
    isOnMap: ([x, y]) => x >= 0 && y >= 0 && x <= 100 && y <= 100,
    onDrag,
    onPointerMove,
    requestFlush: () => {},
  });
});

const event = (options: PointerEventInit = {}) =>
  new PointerEvent("pointermove", { pointerType: "mouse", ...options });
const told = () => onDrag.mock.calls.map(([{ phase, position }]) => [phase, ...position]);

test("tells a drag once for each frame, with its start and the keys", () => {
  expect(pointer.start([10, 10], event())).toBe(true);
  pointer.move([20, 10], event());
  pointer.move([30, 10], event({ shiftKey: true }));
  pointer.flush(true);
  pointer.flush(true);
  pointer.end([40, 10], event({ altKey: true, metaKey: true }));
  pointer.flush(false);
  expect(told()).toEqual([["start", 10, 10], ["move", 30, 10], ["end", 40, 10]]); // prettier-ignore
  expect(onDrag.mock.calls[1]?.[0]).toMatchObject({ start: [10, 10], shiftKey: true });
  expect(onDrag.mock.lastCall?.[0]).toMatchObject({ altKey: true, ctrlKey: true, shiftKey: false });
});

test("the map that moves under a still pointer moves the drag and the preview", () => {
  pointer.hover([20, 20], event());
  pointer.flush(false);
  scale = 2;
  pointer.flush(false);
  expect(onPointerMove.mock.lastCall?.[0]?.position).toEqual([10, 10]);
  pointer.start([20, 20], event());
  scale = 4;
  pointer.flush(true);
  expect(told()).toEqual([["start", 10, 10], ["move", 5, 5]]); // prettier-ignore
});

test("a drag ends once, whatever the tool does in answer", () => {
  onDrag.mockImplementation(({ phase }) => {
    if (phase !== "start") expect(pointer.cancel()).toBe(false);
    return true;
  });
  pointer.start([10, 10], event());
  expect(pointer.cancel()).toBe(true);
  expect(pointer.cancel()).toBe(false);
  pointer.move([20, 20], event());
  pointer.end([20, 20], event());
  pointer.flush(false);
  expect(told()).toEqual([["start", 10, 10], ["cancelled", 10, 10]]); // prettier-ignore
});

test("a drag that nobody wants is not followed", () => {
  onDrag.mockReturnValue(false);
  expect(pointer.start([10, 10], event())).toBe(false);
  pointer.move([20, 20], event());
  pointer.flush(true);
  expect(pointer.cancel()).toBe(false);
  expect(onDrag).toHaveBeenCalledOnce();
});

test("the pointer is told when it moves on the map, not while pressed, and null once outside", () => {
  pointer.hover([10, 10], event());
  pointer.flush(false);
  pointer.hover([20, 10], event());
  pointer.flush(true);
  expect(onPointerMove).toHaveBeenCalledOnce();
  pointer.flush(false);
  pointer.hover([200, 10], event());
  pointer.flush(false);
  pointer.hover(null, event());
  pointer.flush(false);
  pointer.hover([20, 10], event());
  pointer.flush(false);
  const positions = onPointerMove.mock.calls.map(([given]) => given?.position ?? null);
  expect(positions).toEqual([[10, 10], [20, 10], null, [20, 10]]);
});
