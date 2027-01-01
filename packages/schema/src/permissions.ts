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
  show_scene: GM,
  move_token: GM,
  set_token_hidden: GM,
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
};

/**
 * Tells whether the role can send the command at all. That the campaign belongs to the user is for
 * the server to check.
 */
export function canSend(role: ClientRole, command: CommandType): boolean {
  return Object.hasOwn(COMMAND_ROLES, command) && COMMAND_ROLES[command].includes(role);
}
