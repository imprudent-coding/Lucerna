import type { CommandType } from "./commands.ts";
import type { Role } from "./user.ts";

/** Who is at the other end of a connection. The players' screen has a link, not an account. */
export type ClientRole = Role | "players_screen";

const GM: readonly ClientRole[] = ["administrator", "gm"];

/**
 * The roles that can send each command. A command without an entry does not compile. Players can
 * send nothing until they can move their own tokens.
 */
const COMMAND_ROLES: Readonly<Record<CommandType, readonly ClientRole[]>> = {
  create_scene: GM,
  rename_scene: GM,
  delete_scene: GM,
  reorder_scenes: GM,
  set_grid: GM,
  set_scene_image: GM,
  create_creature: GM,
  edit_creature: GM,
  duplicate_creature: GM,
  delete_creature: GM,
  create_monster_template: GM,
  edit_monster_template: GM,
  duplicate_monster_template: GM,
  delete_monster_template: GM,
  create_monsters_from_template: GM,
  add_appearance: GM,
  edit_appearance: GM,
  remove_appearance: GM,
  place_tokens: GM,
  move_tokens: GM,
  step_tokens: GM,
  set_token_size: GM,
  remove_token: GM,
  set_framing: GM,
  reveal_secret_door: GM,
  show_scene: GM,
  move_token: GM,
  set_token_hidden: GM,
  set_tokens_hidden: GM,
  edit_scene: GM,
  set_door_state: GM,
  set_ambient_light: GM,
  set_vision_mode: GM,
  set_curtain: GM,
  set_players_screen_language: GM,
  apply_damage: GM,
  apply_healing: GM,
  add_marker: GM,
  remove_marker: GM,
  set_active_appearance: GM,
  next_turn: GM,
  reorder_initiative: GM,
  add_combatants: GM,
  remove_combatants: GM,
  set_initiative: GM,
  start_combat: GM,
  previous_turn: GM,
  end_combat: GM,
  set_temporary_hit_points: GM,
  set_hit_points: GM,
  set_death_saves: GM,
  add_quick_card: GM,
  edit_quick_card: GM,
  remove_quick_card: GM,
  reorder_quick_cards: GM,
  set_quick_card_uses: GM,
  take_rest: GM,
  add_tip: GM,
  edit_tip: GM,
  remove_tip: GM,
  reorder_tips: GM,
  prepare_scene: GM,
  paint_fog: GM,
  clear_fog: GM,
  clear_exploration: GM,
  undo: GM,
};

/**
 * Tells whether the role can send the command at all. That the campaign belongs to the user is for
 * the server to check.
 */
export function canSend(role: ClientRole, command: CommandType): boolean {
  return Object.hasOwn(COMMAND_ROLES, command) && COMMAND_ROLES[command].includes(role);
}

/** Tells whether the role can run tables at all. Each one only those of its own campaigns. */
export const canOpenTable = (role: ClientRole): boolean => GM.includes(role);
