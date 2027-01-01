// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MapInput, readWheel, wheelDevice, type MapGestures } from "../src/rendering/map-input.ts";

const canvas = document.createElement("canvas");
// jsdom does not have pointer capture.
canvas.setPointerCapture = vi.fn();

let input: MapInput;
const gestures = {
  startDrag: vi.fn<MapGestures["startDrag"]>(),
  drag: vi.fn<MapGestures["drag"]>(),
  drop: vi.fn<MapGestures["drop"]>(),
  cancelDrag: vi.fn<MapGestures["cancelDrag"]>(),
  canDrag: vi.fn<MapGestures["canDrag"]>(),
  pan: vi.fn<MapGestures["pan"]>(),
  zoom: vi.fn<MapGestures["zoom"]>(),
  click: vi.fn<MapGestures["click"]>(),
  doubleClick: vi.fn<MapGestures["doubleClick"]>(),
  contextMenu: vi.fn<MapGestures["contextMenu"]>(),
};

beforeEach(() => {
  vi.resetAllMocks();
  input = new MapInput(canvas, gestures);
});
afterEach(() => {
  input.dispose();
});

function send(type: string, x: number, y: number, options: PointerEventInit = {}): boolean {
  return canvas.dispatchEvent(
    new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, cancelable: true, ...options }),
  );
}

test("a press without movement is a click", () => {
  send("pointerdown", 10, 10);
  send("pointermove", 12, 11);
  send("pointerup", 12, 11);
  expect(gestures.click).toHaveBeenCalledWith([12, 11], expect.anything());
  expect(gestures.pan).not.toHaveBeenCalled();
  expect(gestures.startDrag).not.toHaveBeenCalled();
});

test("drags what is under the first point, and drops it", () => {
  gestures.startDrag.mockReturnValue(true);
  send("pointerdown", 10, 10);
  send("pointermove", 20, 10);
  send("pointermove", 30, 10);
  send("pointerup", 30, 10, { shiftKey: true });
  // The browser always sends it after a release.
  send("lostpointercapture", 30, 10);
  expect(gestures.startDrag.mock.calls).toEqual([[[10, 10]]]);
  expect(gestures.drag.mock.calls).toEqual([[[20, 10]], [[30, 10]]]);
  expect(gestures.drop.mock.calls).toEqual([[[30, 10], true]]);
  expect(gestures.cancelDrag).not.toHaveBeenCalled();
  expect(gestures.click).not.toHaveBeenCalled();
});

test("pans where there is nothing to drag, from the first point", () => {
  send("pointerdown", 10, 10);
  send("pointermove", 20, 15);
  send("pointerup", 20, 15);
  expect(gestures.pan.mock.calls).toEqual([[-10, -5]]);
  expect(gestures.click).not.toHaveBeenCalled();
});

test.each(["middle button", "held space bar"])("the %s pans over tokens too", (way) => {
  gestures.startDrag.mockReturnValue(true);
  if (way === "held space bar") input.holdPan(true);
  send("pointerdown", 10, 10, { button: way === "middle button" ? 1 : 0 });
  send("pointermove", 11, 10);
  send("pointerup", 11, 10);
  expect(gestures.pan.mock.calls).toEqual([[-1, 0]]);
  expect(gestures.startDrag).not.toHaveBeenCalled();
  expect(gestures.click).not.toHaveBeenCalled();
});

test("the browser can interrupt a drag", () => {
  gestures.startDrag.mockReturnValue(true);
  send("pointerdown", 10, 10);
  send("pointermove", 30, 10);
  send("pointercancel", 30, 10);
  send("pointerup", 30, 10);
  expect(gestures.cancelDrag).toHaveBeenCalledOnce();
  expect(gestures.drop).not.toHaveBeenCalled();
});

test("after a cancelled drag the release does nothing", () => {
  gestures.startDrag.mockReturnValue(true);
  send("pointerdown", 10, 10);
  send("pointermove", 30, 10);
  input.cancelDrag();
  send("pointermove", 40, 10);
  send("pointerup", 40, 10);
  expect(gestures.drag).toHaveBeenCalledOnce();
  expect(gestures.drop).not.toHaveBeenCalled();
  expect(gestures.click).not.toHaveBeenCalled();
});

test("two fingers zoom around their middle and pan, also over a token", () => {
  gestures.startDrag.mockReturnValue(true);
  const first = { pointerType: "touch", pointerId: 1 };
  const second = { pointerType: "touch", pointerId: 2 };
  send("pointerdown", 100, 100, first);
  send("pointerdown", 200, 100, second);
  send("pointermove", 300, 100, second);
  expect(gestures.pan.mock.calls).toEqual([[-50, 0]]);
  expect(gestures.zoom.mock.calls).toEqual([[[200, 100], 2]]);
  send("pointerup", 300, 100, second);
  send("pointermove", 110, 100, first);
  expect(gestures.pan).toHaveBeenLastCalledWith(-10, 0);
  send("pointerup", 110, 100, first);
  expect(gestures.click).not.toHaveBeenCalled();
  expect(gestures.startDrag).not.toHaveBeenCalled();
});

test("another finger does not disturb a drag", () => {
  gestures.startDrag.mockReturnValue(true);
  const first = { pointerType: "touch", pointerId: 1 };
  send("pointerdown", 100, 100, first);
  send("pointermove", 120, 100, first);
  send("pointerdown", 300, 300, { pointerType: "touch", pointerId: 2 });
  send("pointermove", 400, 300, { pointerType: "touch", pointerId: 2 });
  send("pointerup", 130, 100, first);
  expect(gestures.zoom).not.toHaveBeenCalled();
  expect(gestures.drop).toHaveBeenCalledOnce();
});

test("the menu replaces that of the browser, and a long press is not a click", () => {
  send("pointerdown", 10, 10, { pointerType: "touch" });
  expect(send("contextmenu", 10, 10)).toBe(false);
  send("pointerup", 10, 10, { pointerType: "touch" });
  expect(gestures.contextMenu).toHaveBeenCalledWith([10, 10], expect.anything());
  expect(gestures.click).not.toHaveBeenCalled();
});

const wheel = { deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, shiftKey: false };

test("tells a wheel from a touchpad", () => {
  expect(wheelDevice({ ...wheel, deltaY: 3, deltaMode: 1 })).toBe("wheel");
  expect(wheelDevice({ ...wheel, deltaY: 100, wheelDeltaY: -120 })).toBe("wheel");
  expect(wheelDevice({ ...wheel, deltaY: 7, wheelDeltaY: -21 })).toBe("touchpad");
  expect(wheelDevice({ ...wheel, deltaX: 5, deltaY: 40, wheelDeltaY: -120 })).toBe("touchpad");
});

test("a wheel and a pinch zoom, two fingers and shift pan", () => {
  const zoomOf = (action: ReturnType<typeof readWheel>) => ("zoom" in action ? action.zoom : NaN);
  expect(zoomOf(readWheel({ ...wheel, deltaY: -100 }, "wheel"))).toBeCloseTo(1.16);
  expect(zoomOf(readWheel({ ...wheel, deltaY: 100 }, "wheel"))).toBeLessThan(1);
  expect(zoomOf(readWheel({ ...wheel, deltaY: -10, ctrlKey: true }, "touchpad"))).toBeCloseTo(1.11);
  expect(readWheel({ ...wheel, deltaX: 5, deltaY: -7 }, "touchpad")).toEqual({ dx: 5, dy: -7 });
  expect(readWheel({ ...wheel, deltaY: 100, shiftKey: true }, "wheel")).toEqual({ dx: 100, dy: 0 });
});

test("a touchpad gesture that looks like a wheel for one event goes on panning", () => {
  const scroll = (deltaY: number, wheelDeltaY: number) => {
    const event = new WheelEvent("wheel", { deltaY, cancelable: true });
    Object.defineProperty(event, "wheelDeltaY", { value: wheelDeltaY });
    canvas.dispatchEvent(event);
  };
  scroll(7, -21);
  scroll(40, -120);
  expect(gestures.pan).toHaveBeenCalledTimes(2);
  expect(gestures.zoom).not.toHaveBeenCalled();
});
