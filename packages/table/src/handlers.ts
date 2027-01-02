import type { Changes, Command, CommandType, Session, TableState } from "@lucerna/schema";
import { findImage, type CommandContext } from "./context.ts";
import * as creatures from "./creatures.ts";
import { editScene } from "./edit-scene.ts";
import { Refusal } from "./refusal.ts";
import * as scenes from "./scenes.ts";
import * as tokens from "./tokens.ts";

export type CommandOf<Type extends CommandType> = Extract<Command, { type: Type }>;

/**
 * What a command changes, without checking limits. It can list entities that stay the same.
 * Throws a `Refusal` if the command cannot be applied.
 */
type Handler<Type extends CommandType> = (
  state: TableState,
  command: CommandOf<Type>,
  context: CommandContext,
) => Changes;

const editSession = (state: TableState, fields: Partial<Session>): Changes => ({
  session: { ...state.session, ...fields },
});

/** Of the phases to come. */
const notSupported = (): never => {
  throw new Refusal({ code: "not_applicable", params: { reason: "not_supported" } });
};

/** A command without an entry does not compile. */
export const HANDLERS: { readonly [Type in CommandType]: Handler<Type> } = {
  create_scene: scenes.createScene,
  rename_scene: (state, { sceneId, name }) => scenes.editScene(state, sceneId, { name }),
  delete_scene: (state, { sceneId }) => scenes.deleteScene(state, sceneId),
  reorder_scenes: (state, { sceneIds }) => scenes.reorderScenes(state, sceneIds),
  set_grid: (state, { sceneId, grid }) => scenes.editScene(state, sceneId, { grid }),
  set_scene_image: scenes.setSceneImage,
  show_scene: (state, { sceneId }) => scenes.showScene(state, sceneId),
  set_framing: scenes.setFraming,
  set_ambient_light: (state, { sceneId, ambientLight }) =>
    scenes.editScene(state, sceneId, { ambientLight }),
  edit_scene: editScene,
  set_door_state: scenes.setDoorState,
  reveal_secret_door: scenes.revealSecretDoor,

  create_creature: creatures.createCreature,
  edit_creature: creatures.editCreature,
  duplicate_creature: (state, { creatureId }, context) =>
    creatures.duplicateCreature(state, creatureId, context),
  delete_creature: (state, { creatureId }) => creatures.deleteCreature(state, creatureId),
  create_monster_template: creatures.createTemplate,
  edit_monster_template: creatures.editTemplate,
  duplicate_monster_template: (state, { templateId }, context) =>
    creatures.duplicateTemplate(state, templateId, context),
  delete_monster_template: (state, { templateId }) => creatures.deleteTemplate(state, templateId),
  create_monsters_from_template: creatures.createFromTemplate,
  add_appearance: creatures.addAppearance,
  edit_appearance: creatures.editAppearance,
  remove_appearance: creatures.removeAppearance,
  set_active_appearance: creatures.setActiveAppearance,

  place_tokens: tokens.placeTokens,
  move_token: (state, move) => tokens.moveTokens(state, [move]),
  move_tokens: (state, { moves }) => tokens.moveTokens(state, moves),
  set_token_hidden: (state, { tokenId, hidden }) => tokens.editToken(state, tokenId, { hidden }),
  set_tokens_hidden: tokens.hideTokens,
  step_tokens: tokens.stepTokens,
  set_token_size: tokens.setTokenSize,
  remove_token: (state, { tokenId }) => tokens.removeToken(state, tokenId),

  set_curtain: (state, { curtain }, context) => {
    if (curtain.imageId !== undefined) findImage(context, curtain.imageId);
    return editSession(state, { curtain });
  },
  set_players_screen_language: (state, { language }) =>
    editSession(state, { playersScreenLanguage: language }),

  set_vision_mode: notSupported,
  apply_damage: notSupported,
  apply_healing: notSupported,
  add_marker: notSupported,
  remove_marker: notSupported,
  next_turn: notSupported,
  reorder_initiative: notSupported,
  add_combatants: notSupported,
  remove_combatants: notSupported,
  set_initiative: notSupported,
  start_combat: notSupported,
  previous_turn: notSupported,
  end_combat: notSupported,
  set_temporary_hit_points: notSupported,
  set_hit_points: notSupported,
  set_death_saves: notSupported,
  add_quick_card: notSupported,
  edit_quick_card: notSupported,
  remove_quick_card: notSupported,
  reorder_quick_cards: notSupported,
  set_quick_card_uses: notSupported,
  take_rest: notSupported,
  add_tip: notSupported,
  edit_tip: notSupported,
  remove_tip: notSupported,
  reorder_tips: notSupported,
  prepare_scene: notSupported,
  paint_fog: notSupported,
  clear_fog: notSupported,
  clear_exploration: notSupported,
  undo: notSupported,
};
