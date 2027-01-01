# 0006: Protocol, permissions and the players' view

## Context

The server talks to two kinds of screen. The GM's gets everything; the players' must never receive
hidden tokens, secret doors or GM notes, not even in a form that only a curious reader of the
network traffic would notice. Leaks must be hard to add by accident when the entities grow.

## Decision

### Messages

**Handshake.** The first client message is `hello` with `protocolVersion`, one integer. `parseHello`
looks at the version before anything else, because a hello of another version may have other fields.
The server answers `welcome`, or an `error` with `unsupported_protocol_version`. There is no ping
message: WebSocket has its own.

**Commands.** `commandSchema` is a union on `type`, read with `parseCommand`. Each command has a
`requestId` chosen by the client, which the server repeats in `accepted` or `rejected`. Commands
say what the GM did, not which fields to write, so the server applies the rules, such as what happens
at 0 hit points. Creating, editing and deleting entities is not covered yet.

**To add a command:** add it to `commandSchema`, add its roles to `COMMAND_ROLES` in
`permissions.ts` (without them it does not compile), and add a valid example and a row of expected
roles to `messages.test.ts`. Raise `PROTOCOL_VERSION` if a client and a server with different code
could no longer understand each other.

**Errors** are `{ code, params }`, without sentences. `invalid_message` carries the errors of note 0002.

**To the GM** the server sends the whole `state`, then `changes`: entities that replace the one with
the same id, grouped by command. Showing another scene sends the whole state again.

**To the players' screen** it sends only whole views. A difference between two views would be one more
thing to keep free of leaks, and a view is small.

### Permissions

The roles are those of the users plus `players_screen`, which has a link and no account. `canSend`
reads one table and denies what is not in it. The administrator can send all that a GM can; a player
and the players' screen can send nothing.

`canSend` knows the role only. **The server must also check the campaign:** a connection is for one
campaign, whose ownership is checked when it opens, and every id in a command must belong to it. An id
of another campaign is `not_found`, as if it did not exist.

### The players' view

`playersViewSchema` declares every object field by field, with strict schemas, and shares only single
values with the entities (an id, a color, the list of conditions). `toPlayersView` names each field
it copies and never uses a spread. So a new field of an entity reaches the players only if someone
writes it in both files. The view has three stages:

| Stage     | Content besides vision mode, language and distance unit                            |
| --------- | ---------------------------------------------------------------------------------- |
| `curtain` | Texts of the tips, illustration                                                    |
| `frozen`  | Nothing: the client keeps its last image, and what the GM does meanwhile stays out |
| `table`   | Scene, creatures, turn order, current turn                                         |

**Visible creatures.** A creature is visible if one of its tokens on the scene is not hidden. Without
any token there, a character is visible and a monster is not, because the GM may have put an ambush in
the turn order before placing it. Everything about the others is left out: tokens, records, places in
the order, attached effects.

**Turn.** When a hidden creature acts, the turn is only `none_visible`. The round is left out too: if it
advanced between two hidden turns, it would tell that they are at least two. If nobody in the order is
visible there is no turn at all, as outside combat.

**Creatures** have id, name, kind, active image, visible markers and two conditional fields. `sight`, with
the range of darkvision, is there only for characters with a token that contribute to the party view:
that browser draws what they see. `wounded`, hit points below the maximum, is there only for monsters
and if the campaign enables it. The size of the active appearance is already applied to the token.
Durations, death saves and ids of markers are left out, since the screen shows icons only.

A `blinded` marker for the GM only still removes `sight`. The effect is what the GM asked for, and the
marker itself is not sent.

**Secret doors.** The view has walls that are whole under the openings, as in the stored scene, and a list
of doors and windows that the client cuts out of them. So a secret door on a wall is simply left out, and
the wall is already there. One in a gap becomes a piece of wall, and its ends move to the wall ends
within 2 pixels, or light would show the crack.

Then all walls, not only those near a secret door, are split into straight pieces; pieces that continue or
overlap each other are joined, and the result is sorted by coordinates. It depends only on where there
is wall, so order, count and split points say nothing about how a stretch was made. Ids are
made from the position in this list, and likewise for openings, lights and zones, as the stored ids are
free text.

**Tips** of the scene in `session.sceneId` are shown under the curtain, because the GM wrote them for
that moment. Only their text is sent, without the scene or the scope.

## Consequences

The server must:

- send a view only when its JSON differs from the last one sent, or a message after a private change
  would reveal that something happened;
- keep the last view of the table while the screen is frozen, and send it before the `frozen` one to a
  screen that reconnects, which has no last image;
- give tokens, creatures and effects random ids, since gaps in a sequence can be counted;
- serve to the players' screen only the files named in its current view.

Known limits:

- Tokens that are not hidden are sent even where the party does not see them, like the map image. The
  browser covers them. Both must be reviewed when players use their own devices.
- A secret door drawn in a gap remains a separate piece if it is not aligned with the walls beside it, exactly
  as an ordinary wall drawn there. If it ends beside a wall without touching it, and not at one of its
  ends, the crack remains: closing it would need coordinates that no one drew. The editor avoids both by
  inserting doors on walls.
- Ids are positions in a list, so they can move to another element when the scene changes.
