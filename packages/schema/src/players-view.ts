import { z } from "zod";
import { distanceUnitSchema } from "./campaign.ts";
import { colorSchema, distanceSchema, idSchema, languageSchema, nameSchema } from "./common.ts";
import { ambientLightSchema, pointSchema } from "./geometry.ts";
import { PROTOCOL_VERSION } from "./handshake.ts";
import { MAX_EXHAUSTION, MAX_ROUNDS } from "./limits.ts";
import { visionModeSchema } from "./session.ts";
import { conditionSchema } from "./status-marker.ts";

// All that the players' screen can receive. Every object is declared here, field by field, and
// only single values are shared with the stored entities: a field added to an entity must not
// arrive here by itself. See docs/decisions/0006 before adding one.

/** Made from the position in the list: the stored ids can be telling. */
const neutralIdSchema = z.string().regex(/^(wall|opening|light|zone)-\d+$/);
const pixelsSchema = z.number();

const wallViewSchema = z.strictObject({
  id: neutralIdSchema,
  /** One straight piece. It is whole under the openings, which the client cuts out. */
  points: z.tuple([pointSchema, pointSchema]),
});

const openingViewSchema = z.discriminatedUnion("type", [
  z.strictObject({
    id: neutralIdSchema,
    type: z.literal("door"),
    from: pointSchema,
    to: pointSchema,
    state: z.enum(["open", "closed"]),
  }),
  z.strictObject({
    id: neutralIdSchema,
    type: z.literal("window"),
    from: pointSchema,
    to: pointSchema,
  }),
]);

const lightViewSchema = z.strictObject({
  id: neutralIdSchema,
  position: pointSchema,
  bright: distanceSchema,
  dim: distanceSchema,
  color: colorSchema,
});

const zoneViewSchema = z.strictObject({
  id: neutralIdSchema,
  type: z.literal("indoor"),
  polygon: z.array(pointSchema),
});

const shapeViewSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("cone"), length: z.number(), direction: z.number() }),
  z.strictObject({ type: z.literal("circle"), radius: z.number() }),
  z.strictObject({
    type: z.literal("line"),
    length: z.number(),
    width: z.number(),
    direction: z.number(),
  }),
  z.strictObject({ type: z.literal("cube"), side: z.number() }),
]);

const effectViewFields = {
  id: idSchema,
  position: pointSchema,
  shape: shapeViewSchema,
  /** Always one of the creatures in the view. */
  attachedCreatureId: idSchema.optional(),
};

const effectViewSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...effectViewFields, type: z.literal("area"), color: colorSchema }),
  z.strictObject({
    ...effectViewFields,
    type: z.literal("animation"),
    source: z.discriminatedUnion("type", [
      z.strictObject({ type: z.literal("built_in"), name: idSchema }),
      z.strictObject({ type: z.literal("video"), fileId: idSchema }),
    ]),
  }),
  z.strictObject({
    ...effectViewFields,
    type: z.literal("light"),
    dim: distanceSchema,
    color: colorSchema,
  }),
  z.strictObject({
    ...effectViewFields,
    type: z.literal("visibility"),
    sight: z.enum(["blocked", "dark"]),
  }),
]);

const tokenViewSchema = z.strictObject({
  id: idSchema,
  creatureId: idSchema,
  position: pointSchema,
  /** In squares, already that of the active appearance. */
  size: z.number(),
});

const sceneViewSchema = z.strictObject({
  image: z.strictObject({ fileId: idSchema, width: pixelsSchema, height: pixelsSchema }),
  grid: z.strictObject({ size: pixelsSchema, offsetX: pixelsSchema, offsetY: pixelsSchema }),
  /** The part of the image to fit in the screen. Absent for the whole map. */
  framing: z
    .strictObject({ x: pixelsSchema, y: pixelsSchema, width: pixelsSchema, height: pixelsSchema })
    .optional(),
  ambientLight: ambientLightSchema,
  walls: z.array(wallViewSchema),
  openings: z.array(openingViewSchema),
  lights: z.array(lightViewSchema),
  zones: z.array(zoneViewSchema),
  effects: z.array(effectViewSchema),
  tokens: z.array(tokenViewSchema),
  exploration: z
    .strictObject({
      cellSize: pixelsSchema,
      columns: z.int(),
      rows: z.int(),
      seen: z.base64(),
    })
    .optional(),
});

const markerViewSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("condition"), condition: conditionSchema }),
  z.strictObject({ type: z.literal("exhaustion"), level: z.int().min(1).max(MAX_EXHAUSTION) }),
  z.strictObject({ type: z.literal("down") }),
  z.strictObject({ type: z.literal("stable") }),
  z.strictObject({ type: z.literal("dead") }),
  z.strictObject({ type: z.literal("concentration") }),
  z.strictObject({ type: z.literal("custom"), name: nameSchema, color: colorSchema }),
]);

const creatureViewFields = {
  id: idSchema,
  name: nameSchema,
  /** Image of the active appearance. */
  /** That of the active appearance. Without one, the initials of the name are shown. */
  imageId: idSchema.optional(),
  markers: z.array(markerViewSchema),
};

const creatureViewSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...creatureViewFields,
    kind: z.literal("character"),
    /** Present when what the character sees is part of the party view. */
    sight: z.strictObject({ darkvision: distanceSchema }).optional(),
  }),
  z.strictObject({
    ...creatureViewFields,
    kind: z.literal("monster"),
    /** Present when the campaign shows it. */
    wounded: z.boolean().optional(),
  }),
]);

const settingsFields = {
  visionMode: visionModeSchema,
  language: languageSchema,
  distanceUnit: distanceUnitSchema,
};

export const playersViewSchema = z.discriminatedUnion("stage", [
  /** The curtain is down: nothing about any scene. */
  z.strictObject({
    ...settingsFields,
    stage: z.literal("curtain"),
    tips: z.array(z.string()),
    imageId: idSchema.optional(),
  }),
  /** The client keeps what it was showing, while the GM works. */
  z.strictObject({ ...settingsFields, stage: z.literal("frozen") }),
  z.strictObject({
    ...settingsFields,
    stage: z.literal("table"),
    /** Absent before the first scene is shown. */
    scene: sceneViewSchema.optional(),
    /** Those with a token in the view or a place in `initiative`. */
    creatures: z.array(creatureViewSchema),
    /** Ids of creatures, in turn order. */
    initiative: z.array(idSchema),
    /** Absent outside combat. Always a creature in `initiative`. */
    turn: z
      .strictObject({ creatureId: idSchema, round: z.int().min(1).max(MAX_ROUNDS) })
      .optional(),
  }),
]);
export type PlayersView = z.infer<typeof playersViewSchema>;

const noParams = z.strictObject({});

/** What the server sends to the players' screen. The view is always whole. */
export const playersServerMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("welcome"),
    protocolVersion: z.literal(PROTOCOL_VERSION),
  }),
  z.strictObject({ type: z.literal("alive") }),
  z.strictObject({ type: z.literal("view"), view: playersViewSchema }),
  z.strictObject({
    type: z.literal("error"),
    error: z.discriminatedUnion("code", [
      z.strictObject({
        code: z.literal("unsupported_protocol_version"),
        params: z.strictObject({ supported: z.number(), received: z.number() }),
      }),
      z.strictObject({ code: z.literal("hello_expected"), params: noParams }),
      z.strictObject({ code: z.literal("forbidden"), params: noParams }),
      z.strictObject({ code: z.literal("internal_error"), params: noParams }),
    ]),
  }),
]);
export type PlayersServerMessage = z.infer<typeof playersServerMessageSchema>;
