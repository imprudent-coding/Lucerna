import type {
  Changes,
  Command,
  CommandType,
  Session,
  StepSummary,
  TableState,
} from "@lucerna/schema";
import * as combat from "./combat.ts";
import { findImage, type CommandContext } from "./context.ts";
import * as creatures from "./creatures.ts";
import { editScene } from "./edit-scene.ts";
import * as fog from "./fog.ts";
import * as hitPoints from "./hit-points.ts";
import * as markers from "./markers.ts";
import * as quickCards from "./quick-cards.ts";
import { refuseBecause } from "./refusal.ts";
import * as scenes from "./scenes.ts";
import * as tips from "./tips.ts";
import * as tokens from "./tokens.ts";
import { undo } from "./undo-steps.ts";

export type CommandOf<Type extends CommandType> = Extract<Command, { type: Type }>;

/** With the markers whose time is over, which are not in the state any more. */
export type Outcome = Changes & { expired?: StepSummary["expired"] };

/**
 * What a command changes, without checking limits. It can list entities that stay the same.
 * Throws a `Refusal` if the command cannot be applied.
 */
type Handler<Type extends CommandType> = (
  state: TableState,
  command: CommandOf<Type>,
  context: CommandContext,
) => Outcome;

const editSession = (state: TableState, fields: Partial<Session>): Changes => ({
  session: { ...state.session, ...fields },
});

/** Of the phases to come. */
const notSupported = (): never => {
  throw refuseBecause("not_supported");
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

  apply_damage: hitPoints.applyDamage,
  apply_healing: hitPoints.applyHealing,
  set_hit_points: hitPoints.setHitPoints,
  set_temporary_hit_points: hitPoints.setTemporaryHitPoints,
  set_death_saves: hitPoints.setDeathSaves,
  take_rest: hitPoints.takeRest,
  add_marker: markers.addMarker,
  remove_marker: markers.removeMarker,

  add_combatants: combat.addCombatants,
  remove_combatants: combat.removeCombatants,
  set_initiative: combat.setInitiative,
  reorder_initiative: combat.reorderInitiative,
  start_combat: combat.startCombat,
  next_turn: combat.nextTurn,
  previous_turn: combat.previousTurn,
  end_combat: combat.endCombat,
  undo,

  add_quick_card: quickCards.addQuickCard,
  edit_quick_card: quickCards.editQuickCard,
  remove_quick_card: quickCards.removeQuickCard,
  reorder_quick_cards: quickCards.reorderQuickCards,
  set_quick_card_uses: quickCards.setQuickCardUses,

  add_tip: tips.addTip,
  edit_tip: tips.editTip,
  remove_tip: tips.removeTip,
  reorder_tips: tips.reorderTips,

  set_vision_mode: (state, { visionMode }) => editSession(state, { visionMode }),
  paint_fog: fog.paintFog,
  clear_fog: fog.clearFog,
  clear_exploration: fog.clearExploration,

  prepare_scene: notSupported,
};
