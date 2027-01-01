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
  startDraw: vi.fn<MapGestures["startDraw"]>(),
  draw: vi.fn<MapGestures["draw"]>(),
  endDraw: vi.fn<MapGestures["endDraw"]>(),
  cancelDraw: vi.fn<MapGestures["cancelDraw"]>(),
  hover: vi.fn<MapGestures["hover"]>(),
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

const points = (gesture: { mock: { calls: unknown[][] } }) =>
  gesture.mock.calls.map(([point]) => point);

test("the active tool has the drag before the token, and the release ends it once", () => {
  gestures.startDraw.mockReturnValue(true);
  gestures.startDrag.mockReturnValue(true);
  send("pointerdown", 10, 10);
  send("pointermove", 20, 10);
  send("pointerup", 30, 10);
  send("lostpointercapture", 30, 10);
  expect(points(gestures.startDraw)).toEqual([[10, 10]]);
  expect(points(gestures.draw)).toEqual([[20, 10]]);
  expect(points(gestures.endDraw)).toEqual([[30, 10]]);
  expect(gestures.cancelDraw).not.toHaveBeenCalled();
  expect(gestures.startDrag).not.toHaveBeenCalled();
  expect(gestures.pan).not.toHaveBeenCalled();
});

test("with an active tool the wheel zooms during a drag, and the middle button and space pan", () => {
  gestures.startDraw.mockReturnValue(true);
  send("pointerdown", 10, 10);
  send("pointermove", 20, 10);
  canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 3, deltaMode: 1, cancelable: true }));
  expect(gestures.zoom).toHaveBeenCalledOnce();
  send("pointerup", 20, 10);
  expect(gestures.endDraw).toHaveBeenCalledOnce();

  send("pointerdown", 10, 10, { button: 1 });
  send("pointermove", 20, 10);
  send("pointerup", 20, 10);
  input.holdPan(true, "space");
  input.holdPan(false);
  send("pointerdown", 10, 10);
  send("pointermove", 20, 10);
  send("pointerup", 20, 10);
  expect(gestures.pan).toHaveBeenCalledTimes(2);
  expect(gestures.startDraw).toHaveBeenCalledOnce();
});

test.each([
  ["Escape", () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))],
  ["a window without focus", () => window.dispatchEvent(new Event("blur"))],
  ["a lost pointer", () => send("pointercancel", 30, 10)],
])("%s cancels the drag of a tool once", (_, interrupt) => {
  gestures.startDraw.mockReturnValue(true);
  send("pointerdown", 10, 10);
  send("pointermove", 30, 10, { buttons: 1 });
  gestures.hover.mockClear();
  interrupt();
  interrupt();
  send("pointermove", 40, 10, { buttons: 1 });
  send("pointerup", 40, 10);
  send("lostpointercapture", 40, 10);
  expect(gestures.cancelDraw).toHaveBeenCalledOnce();
  expect(gestures.draw).toHaveBeenCalledOnce();
  expect(gestures.endDraw).not.toHaveBeenCalled();
  expect(gestures.click).not.toHaveBeenCalled();
  // The button is still down.
  expect(gestures.hover).not.toHaveBeenCalled();
});

test("Escape is left to the page unless something is dragged", () => {
  const press = () => {
    const event = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(press()).toBe(false);
  gestures.startDrag.mockReturnValue(true);
  send("pointerdown", 10, 10);
  send("pointermove", 30, 10);
  expect(press()).toBe(true);
  expect(gestures.cancelDrag).toHaveBeenCalledOnce();
  expect(press()).toBe(false);
});

test("one finger draws, and a second one cancels that and zooms", () => {
  gestures.startDraw.mockReturnValue(true);
  const first = { pointerType: "touch", pointerId: 1 };
  const second = { pointerType: "touch", pointerId: 2 };
  send("pointerdown", 100, 100, first);
  send("pointermove", 120, 100, first);
  expect(gestures.draw).toHaveBeenCalledOnce();
  send("pointerdown", 220, 100, second);
  expect(gestures.cancelDraw).toHaveBeenCalledOnce();
  send("pointermove", 320, 100, second);
  expect(gestures.zoom.mock.calls).toEqual([[[220, 100], 2]]);
  send("pointerup", 320, 100, second);
  send("pointerup", 120, 100, first);
  expect(gestures.endDraw).not.toHaveBeenCalled();
  expect(gestures.cancelDraw).toHaveBeenCalledOnce();
  expect(gestures.hover).not.toHaveBeenCalled();
});

test("a palm on the screen does not disturb a pen that draws", () => {
  gestures.startDraw.mockReturnValue(true);
  send("pointerdown", 100, 100, { pointerType: "pen" });
  send("pointermove", 120, 100, { pointerType: "pen" });
  send("pointerdown", 300, 300, { pointerType: "touch", pointerId: 2 });
  send("pointerup", 130, 100, { pointerType: "pen" });
  expect(gestures.cancelDraw).not.toHaveBeenCalled();
  expect(gestures.endDraw).toHaveBeenCalledOnce();
});

test("follows the free pointer until it leaves", () => {
  send("pointermove", 5, 6);
  send("pointerleave", 0, 6);
  expect(points(gestures.hover)).toEqual([[5, 6], null]);
});

test("the cursor is that of the tool, unless the map is held", () => {
  gestures.canDrag.mockReturnValue(true);
  send("pointermove", 5, 6);
  expect(canvas.style.cursor).toBe("grab");
  input.setCursor("crosshair");
  send("pointermove", 6, 6);
  expect(canvas.style.cursor).toBe("crosshair");
  input.holdPan(true);
  expect(canvas.style.cursor).toBe("grab");
  input.holdPan(false);
  expect(canvas.style.cursor).toBe("crosshair");
  input.setCursor(null);
  expect(canvas.style.cursor).toBe("default");
});
