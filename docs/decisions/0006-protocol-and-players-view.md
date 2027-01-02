# 0006: Protocol, permissions and the players' view

## Context

The server talks to two kinds of screen. The GM's gets everything; the players' must never receive
hidden tokens, secret doors or GM notes, not even in a form that only a curious reader of the
network traffic would notice. Leaks must be hard to add by accident when the entities grow.

## Decision

### Messages

What follows is the form of the messages. Their order, the recovery after a lost connection and the
limits are in note 0018.

**Handshake.** The first client message is `hello` with `protocolVersion`, one integer. `parseHello`
looks at the version before anything else, because a hello of another version may have other fields.
The server answers `welcome`, or an `error` with `unsupported_protocol_version`. The second message says
which table to open (note 0018).

**Commands.** `commandSchema` is a union on `type`, read with `parseCommand`. Each command has a
`requestId` chosen by the client, which the server repeats in `accepted` or `rejected`. Commands
say what the GM did, not which fields to write, so the server applies the rules, such as what happens
at 0 hit points. Those that create, edit and delete entities are described in note 0013.

**To add a command:** add it to `commandSchema`, add its roles to `COMMAND_ROLES` in
`permissions.ts` (without them it does not compile), and add a valid example and a row of expected
roles to `messages.test.ts`. Raise `PROTOCOL_VERSION` if a client and a server with different code
could no longer understand each other.

**Errors** are `{ code, params }`, without sentences. `invalid_message` carries the errors of note 0002.

**To the GM** the server sends the whole `state`, then `changes`: entities that replace the one with
the same id, grouped by command. Showing another scene is a change of the session like any other, because
the state has all the scenes.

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
it copies and never spreads an entity. So a new field of an entity reaches the players only if someone
writes it in both files. The view has three stages:

| Stage     | Content besides vision mode, language and distance unit                            |
| --------- | ---------------------------------------------------------------------------------- |
| `curtain` | Texts of the tips, illustration                                                    |
| `frozen`  | Nothing: the client keeps its last image, and what the GM does meanwhile stays out |
| `table`   | Scene, creatures, turn order, current turn                                         |

**Visible creatures.** A creature is visible if one of its tokens on the scene is not hidden. Without
any token there, a monster is hidden, because the GM may have put an ambush in the turn order before
placing it, and so is a character with a hidden token on another scene. For this the state has the
tokens of every scene. If the scene to show is missing from the state, no creature is sent.
Everything about hidden creatures is left out: tokens, records, places in the order, attached effects.

**Turn.** While a hidden creature acts, the view keeps the turn on the visible creature before it in
the order, with the round it had then: one less if that is past the top of the order. So passing the
turn to a hidden creature changes nothing in the view. In the first round, if no visible creature comes
before the hidden one, there is no turn, as before combat; the same if nobody in the order is visible.
It is computed from the current state alone, in one function, `viewTurn`. At the table, a turn that
seems long can still raise a suspicion.

**Creatures** have id, name, kind, active image, visible markers and two conditional fields. `sight`, with
the range of darkvision, is there only for characters with a token that contribute to the party view:
that browser draws what they see. `wounded`, hit points below the maximum, is there only for monsters
and if the campaign enables it. The size of the active appearance is already applied to the token.
Durations, death saves and ids of markers are left out, since the screen shows icons only.

A `blinded` marker for the GM only still removes `sight`. The effect is what the GM asked for, and the
marker itself is not sent.

**Secret doors.** The view has walls that are whole under the openings, as in the stored scene, and a
list of doors and windows that the client cuts out of them. So a secret door on a wall is left out, and
the wall is already there, just as if the door had never been drawn. Where the walls under it leave a gap, or a crack of any width, a piece of
wall goes from one wall end to the other. Where the door ends with no wall, its end moves to a wall end
within 2 pixels. If there is only the side of a wall, it moves by whole pixels until it crosses it,
because the exact point on a slanted wall would have telling decimals.

Then all walls, not only those near a secret door, are split into straight pieces. Pieces that continue
or overlap each other are joined, and so are two pieces that meet at a vertex within 2 pixels of the
line between their other ends, as when a slanted wall was drawn in parts on whole pixels. The result is
sorted by coordinates. Ids are made from the position in this list, and likewise for openings, lights
and zones, as the stored ids are free text.

Joining can move a wall by up to 2 pixels. It does not happen if another wall would come off, if a door
or a window would no longer lie on the wall, or if a light is within 2 pixels of it and could change
side.

Where a door or a window overlaps a secret door, the secret door wins, as in the stored scene: the view
has only the part beside it, if it is wider than 4 pixels. That part ends on its own line, and not at the end of the secret door (note 0024). Refusing such a scene would have made valid files of version 1 invalid.

**Cost.** Making the walls is the slowest part of the view, and most changes do not touch them. The server
keeps the result of `toPlayersWalls(scene, previous)` for each table and gives it to `toPlayersView`. It
carries the geometry it was made from, and the view ignores it if that is not the geometry of the
scene shown, so walls of another scene, or old ones, cannot be sent: at worst they are made again.

The work on a hostile map is bounded, so that it takes seconds and not minutes. Beyond 200,000 walls
beside secret doors, a secret door is a wall as drawn; beyond 50 million comparisons or 500,000
close pairs, pieces are joined only if exactly on one line. No real map comes near these numbers.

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

- The map image is sent whole, and the browser covers it. It must be reviewed when players use their own devices.
  Since note 0027, tokens are sent only where the vision mode shows them.
- In some cases a secret door remains a separate piece of wall, exactly as a wall drawn there. It is not
  marked in any way, but a short piece as long as a door can raise a suspicion:
  - off any wall, or standing out of the end of one at an angle;
  - across a corner, where it cuts the corner beside the real walls;
  - in a gap between walls that are not on one line within 2 pixels;
  - in a slanted gap where the pieces could not be joined for one of the reasons above, for example
    because another wall starts from the edge of the gap.

  Inserting secret doors on whole walls, as the editor does, avoids all of them.

- Where walls are joined, the two screens can differ by up to 2 pixels. A token closer than that to a wall
  could see from the other side of it.
- Ids are positions in a list, so they can move to another element when the scene changes.
