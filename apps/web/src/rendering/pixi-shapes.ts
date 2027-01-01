import {
  Buffer,
  BufferUsage,
  Color,
  Container,
  earcut,
  Geometry,
  Mesh,
  Shader,
  Text,
  UniformGroup,
} from "pixi.js";
import { INSTANCE_LENGTH, toInstances, type ShapeTools } from "./shape-instances.ts";
import type { MapShape } from "./shapes.ts";

const VERTEX = `#version 300 es
in vec2 aCorner;
in vec4 aEnds;
in vec4 aStyle;
in vec3 aKind;
in vec4 aColor;
out vec2 vLocal;
flat out vec4 vSize;
flat out vec3 vDash;
flat out vec4 vColor;
flat out float vKind;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform float uScale;
uniform float uPixel;
void main() {
  // Lengths become pixels of the map.
  float unit = aKind.y > 0.5 ? 1.0 / uScale : 1.0;
  float halfWidth = aStyle.x * unit;
  float border = 1.0 / uPixel;
  vec2 position;
  vLocal = vec2(0.0);
  vSize = vec4(0.0, halfWidth, 0.0, 0.0);
  vDash = vec3(aStyle.yz * unit, aStyle.w);
  if (aKind.x < 0.5) {
    position = aCorner.y < 0.5 ? aEnds.xy : aCorner.x < 0.5 ? aEnds.zw : aStyle.xy;
  } else if (aKind.x < 1.5) {
    vec2 line = aEnds.zw - aEnds.xy;
    float size = length(line);
    vec2 along = size > 0.0 ? line / size : vec2(1.0, 0.0);
    float around = halfWidth + border;
    vLocal = vec2(mix(-around, size + around, aCorner.x), mix(-around, around, aCorner.y));
    position = aEnds.xy + along * vLocal.x + vec2(-along.y, along.x) * vLocal.y;
    vSize.x = size;
  } else {
    float radius = aEnds.z * (aKind.z > 0.5 ? 1.0 / uScale : 1.0);
    vLocal = (aCorner * 2.0 - 1.0) * (radius + halfWidth + border);
    position = aEnds.xy + vLocal;
    vSize.x = radius;
  }
  vColor = aColor;
  vKind = aKind.x;
  mat3 matrix = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((matrix * vec3(position, 1.0)).xy, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vLocal;
flat in vec4 vSize;
flat in vec3 vDash;
flat in vec4 vColor;
flat in float vKind;
out vec4 finalColor;
uniform float uPixel;
void main() {
  if (vKind < 0.5) {
    finalColor = vColor;
    return;
  }
  // How far outside the shape, in pixels of the map.
  float outside;
  float along;
  if (vKind < 1.5) {
    along = clamp(vLocal.x, 0.0, vSize.x);
    outside = length(vLocal - vec2(along, 0.0)) - vSize.y;
  } else if (vKind < 2.5) {
    outside = length(vLocal) - vSize.x;
  } else {
    outside = abs(length(vLocal) - vSize.x) - vSize.y;
    along = (atan(vLocal.y, vLocal.x) + 3.14159265) * vSize.x;
  }
  float period = vDash.x + vDash.y;
  if (vKind != 2.0 && vDash.y > 0.0) {
    float place = mod(vDash.z + along, period);
    outside = max(outside, place < vDash.x ? -min(place, vDash.x - place) : min(place - vDash.x, period - place));
  }
  finalColor = vColor * clamp(0.5 - outside * uPixel, 0.0, 1.0);
}`;

const TOOLS: ShapeTools = {
  readColor: (color) => {
    const { red, green, blue, alpha } = new Color(color);
    return [red, green, blue, alpha];
  },
  triangulate: (coordinates) => earcut(coordinates),
};

const LABEL_BORDER = "#15120f";
/** Sharper than the page, for a screen with another density. */
const LABEL_RESOLUTION = 2;
const BYTES = Float32Array.BYTES_PER_ELEMENT;

type Label = Extract<MapShape, { kind: "label" }>;

/**
 * The shapes of one owner. All but the labels are one draw call, with one instance for each segment,
 * circle or triangle. The shader gives lines their width, so the camera changes two numbers.
 */
export class PixiShapes {
  readonly container = new Container();
  readonly #corners = new Buffer({
    data: new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
    usage: BufferUsage.VERTEX,
  });
  #data = new Float32Array(INSTANCE_LENGTH);
  readonly #buffer = new Buffer({
    data: this.#data,
    usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
  });
  readonly #geometry: Geometry;
  readonly #uniforms = new UniformGroup({
    uScale: { value: 1, type: "f32" },
    uPixel: { value: 1, type: "f32" },
  });
  readonly #mesh: Mesh<Geometry, Shader>;
  /** Of each shape, until another object takes its place. */
  #instances = new Map<MapShape, readonly number[]>();
  #labels = new Map<Label, Text>();

  constructor() {
    const attribute = (offset: number, format: "float32x3" | "float32x4") => ({
      buffer: this.#buffer,
      format,
      instance: true,
      stride: INSTANCE_LENGTH * BYTES,
      offset: offset * BYTES,
    });
    this.#geometry = new Geometry({
      topology: "triangle-strip",
      attributes: {
        aCorner: { buffer: this.#corners, format: "float32x2" },
        aEnds: attribute(0, "float32x4"),
        aStyle: attribute(4, "float32x4"),
        aKind: attribute(8, "float32x3"),
        aColor: attribute(11, "float32x4"),
      },
    });
    this.#mesh = new Mesh({
      geometry: this.#geometry,
      shader: Shader.from({
        gl: { vertex: VERTEX, fragment: FRAGMENT },
        resources: { shapes: this.#uniforms },
      }),
    });
    this.container.addChild(this.#mesh);
  }

  /** Only the objects that are not the same as last time are computed again. */
  update(shapes: readonly MapShape[]): void {
    const instances = new Map<MapShape, readonly number[]>();
    let length = 0;
    for (const shape of shapes) {
      const numbers = this.#instances.get(shape) ?? toInstances(shape, TOOLS);
      instances.set(shape, numbers);
      length += numbers.length;
    }
    this.#instances = instances;
    const last = this.#data;
    // With some room, as a larger buffer is another one for the graphics card.
    if (length > last.length) this.#data = new Float32Array(Math.ceil(length * 1.5));
    let offset = 0;
    for (const numbers of instances.values()) {
      this.#data.set(numbers, offset);
      offset += numbers.length;
    }
    if (this.#data === last) this.#buffer.update();
    else this.#buffer.data = this.#data;
    this.#geometry.instanceCount = length / INSTANCE_LENGTH;
    this.#mesh.visible = length > 0;
    this.#updateLabels(shapes.filter((shape) => shape.kind === "label"));
  }

  /** The pixels of the page for each pixel of the map, and those of the screen for each one of the page. */
  setScale(scale: number, pixelRatio: number): void {
    const { uniforms } = this.#uniforms;
    uniforms.uScale = scale;
    uniforms.uPixel = scale * pixelRatio;
    for (const [label, text] of this.#labels) placeLabel(text, label, scale);
  }

  destroy(): void {
    const { shader } = this.#mesh;
    this.container.destroy({ children: true });
    this.#geometry.destroy(true);
    shader?.destroy();
  }

  #updateLabels(labels: readonly Label[]): void {
    const last = this.#labels;
    // A label that only moves keeps its picture.
    const free = new Map([...last].map(([label, text]) => [label.id, { label, text }]));
    this.#labels = new Map();
    for (const label of labels) {
      const old = free.get(label.id);
      free.delete(label.id);
      const text = old?.text ?? new Text({ anchor: 0.5, resolution: LABEL_RESOLUTION });
      if (!old) this.container.addChild(text);
      if (text.text !== label.text) text.text = label.text;
      if (old?.label.color !== label.color || old.label.size !== label.size) {
        text.style = {
          fontFamily: "system-ui, sans-serif",
          fontSize: label.size ?? 14,
          fontWeight: "600",
          fill: label.color,
          stroke: { color: LABEL_BORDER, width: 4, join: "round" },
        };
      }
      this.#labels.set(label, text);
    }
    for (const { text } of free.values()) text.destroy();
  }
}

function placeLabel(
  text: Text,
  { position: [x, y], offset: [dx, dy] = [0, 0] }: Label,
  scale: number,
) {
  text.scale.set(1 / scale);
  text.position.set(x + dx / scale, y + dy / scale);
}
