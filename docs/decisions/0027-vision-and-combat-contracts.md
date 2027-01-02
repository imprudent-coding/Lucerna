# 0027: Contracts for vision, combat and staging

## Context

Phase 4 is built by several people at once. This note fixes what they share: commands, stored fields, the view of
the players, and what the players' screen can say. The commands are declared here and answer `not_supported` until their own
task runs them. Notes 0004, 0006, 0012, 0013 and 0018 stay valid except where this one says otherwise.

## Decision

### Commands that can be repeated

Two windows of the GM, or a double click, must not do a thing twice. So commands say how things will be, or name what the
sender saw:

- `next_turn` and `previous_turn` carry `from`, the turn on the screen of the sender. If it is another one now, they
  are refused with `changed_elsewhere`.
- `set_hit_points`, `set_temporary_hit_points`, `set_death_saves`, `set_quick_card_uses` and `set_initiative` give the final value.
- `undo` names the step to undo.

Damage and healing are differences, as the GM types them: two of them are two blows.

### Initiative

An initiative without a turn is being prepared. `add_combatants` and `set_initiative` fill it, `start_combat` gives the first
turn, `end_combat` empties it. Creatures come and go at any time.

**The page of the GM rolls for the monsters** and sends the results, like those typed for the players. So the same command always
has the same effect, `packages/table` still has no randomness, and the preview works like the server. A GM who cheats only cheats at
their own table.

**Removing the creature whose turn it is** passes the turn to the next in the order, in the next round if it was the last. Its own turn does
not count as ended, so the markers counted on it do not go down then. Without anyone left there is no turn.

`previous_turn` only moves back in the order. What expired does not return: that is for `undo`.

### Hit points, rests and death saves

- Temporary hit points replace those that there were, as in the 2014 rules, where they never add up.
- `set_death_saves` is one command for a success, a failure and clearing. Three successes make the creature stable, and three
  failures dead. `add_marker` with `stable` or `dead` does it at once, because a vital state replaces another.
- **A long rest** gives back all hit points and all cards, removes temporary hit points and one level of exhaustion. A creature at 0 hit points
  or dead gains nothing, as the rules ask for at least 1, and does not stop the others. **A short rest** only gives back the cards that
  recover with it: hit dice are not in the program, so the GM types the healing.
- **`set_hit_points` to 0** has the effect of falling: a character becomes down, unconscious and prone, and a monster dead. Who was already at 0
  or dead stays as it is. **Above 0** it takes away the state at 0 hit points and what came with the fall, and brings back the dead.
- **Concentration checks.** After damage, `lastStep.concentrationChecks` has who must make one and its difficulty, as data for the GM
  only. Who loses its concentration with the damage itself, for example by falling, has none. The result is for the GM to apply.

### Duration of a marker

`roundsLeft` goes down by one, unless the marker says otherwise, **at the end of each turn of one creature**, and at 0 the marker goes away. The creature is the one
with the marker, or `turnOf`. So "until the end of its next turn" and "until the end of the caster's next turn", the usual
durations of the 2014 rules, are both one round.

- The end of a turn that was already going on when the marker was added does not count. The server writes it as `addedInTurn`, and removes it
  when that turn ends. Note 0013 has the two other cases in which it is written.
- With `countsAt: "start"` the **start** of each turn counts instead, for "until the start of your next turn". The turn in which the marker was
  added has already started, so one round is enough here too.
- If that creature is not in the order, or was deleted, its turn ends with the round. `turnOf` is not a checked reference.
- Outside combat nothing goes down.

What expired is in `lastStep.expired`, as markers and not as a sentence. It reaches every window of the GM with the change,
is still there after a reload, and goes away with an undo or with the next step.

`fromFall` tells that a creature is unconscious because it fell to 0 hit points, so healing takes away only that. A command
cannot give it.

### Undo in play

**The server keeps a bounded history**, the last 100 steps of each campaign and at most 5 million characters of JSON, in the table
`undo_steps`. The last one is always kept. An inverse made by the
window, as in note 0024, would need the window to know what the rules did to each creature, and two windows would have
two histories of one fight.

- A step keeps **the fields that the command changed, as they were**: hit points, markers and uses of the cards of each creature, the
  initiative with its turn, the fog of a scene. Undoing one leaves alone what else happened to the same creature, such as its
  name or its appearance.
- **The fog** has only the masks that the command changed. `covered` and `revealed` replace those that are there, as nothing else changes them. `seen` is
  kept only by `clear_exploration`, and is added to what the party has explored since: undoing a stroke never touches it. The step has the size
  of the cells. If they are no longer those of the scene, as after another image, or there is no exploration, the fog stays as it is and the
  step is undone all the same. So no command of the fog deletes an exploration: it empties its masks.
- **The uses of a card** are cut to the maximum that it has now, and a card that is gone, or has no limit any more, is skipped. So editing
  and removing cards, which is preparing and not playing, makes no step and never blocks one.
- Every other command that changes those fields makes a step, so the last one always starts from what is there. They are listed in `undo-step.ts`.
  Deleting a creature is not undone. A step undone after it skips the creature, also in the initiative.
- Its id is the revision that the command made. `undo` with an id that is no longer the last is refused with `changed_elsewhere`.
- The windows receive only `lastStep`, which is what the button needs: the command, the creatures and what expired.
- **A step that cannot be read** never stops the campaign from opening, nor a command. It counts as the end of the history: it and the older ones
  are deleted, because undoing those without it would start from the wrong place. The log says it, without the content.
- A step is saved in the transaction of its command, so it survives a restart. There is no redo.

**With the undo of the editor.** They never touch the same data: that one changes walls, openings, lights, zones and ambient light,
and this one the fight and the fog. While the map is being edited the key undoes the edits of that window. Otherwise it undoes the last
thing done in play, by any window.

### Manual fog

`Exploration` gets two masks with the cells of `seen`. Each place is as the first of these says:

1. `covered`: black, and no token there but those of the characters, even if one looks at it
2. seen now: as the light and the mode say, with its tokens
3. `seen` or `revealed`: darkened, without tokens
4. black

So revealing shows the map and never a monster, and covering wins over everything. The mode `everything` has no fog at all. The party's `seen` is
not touched by the GM's fog, so erasing it gives back exactly what there was.

A stroke is sent as its points and its radius, not as cells. The largest one fits in a message. The server turns it into cells.

### The view of the players

`toPlayersView(state, walls, vision)` has the rules on what is sent. `vision` has the ids of the tokens in sight, and comes from who can
call the engine. Without it, only the tokens of the characters that look are sent.

| Mode                 | `sight` in                          | `highlightedId`      | Explored and fog |
| -------------------- | ----------------------------------- | -------------------- | ---------------- |
| `everything`         | Nobody: all tokens not hidden       |                      | No               |
| `party`              | All the characters                  |                      | Yes              |
| `active_only`        | The active one; otherwise the party |                      | Yes              |
| `active_highlighted` | All the characters                  | The active character | Yes              |

- **`listWatchers`** gives the characters whose view is shown. The vision must be computed for exactly those. Each has its own token
  in the view even when it sees nothing, and `sight` only if it can see.
- **The active character** comes from the turn as the players see it. So while a monster that they do not know acts, nothing changes.
- **Monsters known.** `session.knownCreatureIds` has those that the players have seen on the scene shown. Only they enter the turn order
  of the players, and while one is out of sight only its name is sent, without image, markers or `wounded`.
- An effect attached to a creature out of sight is not sent, because it would tell where the creature is.

The task that computes the vision must also:

- add to `knownCreatureIds` the monsters in sight, in the same change as the command, and not while the curtain is lowered or the
  screen is frozen. A new one can change whose turn the players see, and so who looks: repeat until nothing is added;
- remove a monster from it when the GM hides it. Changing scene already empties it;
- leave out of `vision` the tokens in covered cells;
- replace `playersView` of `packages/table`, which still shows everything, and keep the last view while the screen is frozen.

### Loading the next map

`preload` names at most two files: the map of the scene behind the lowered curtain, and that of the scene in `prepare_scene`. Nothing else of the scene is sent, not even
its size. Without one of these two acts of the GM the file is not named, and the server does not serve it. While the screen is frozen nothing is named, even with the curtain lowered.

### What the players' screen can say

Two messages, `image_ready` and `image_failed`, each with the id of a file. `parsePlayersMessage` refuses anything else, and reads nothing longer than
256 characters. The server must ignore a file that is not in the last view of that screen, read at most 50 messages at once and then 5 each
second, and tell the GM only when something changes. They are not commands, and the players' screen still can send none.

The GM receives `players_screens`: for each open screen, the files ready and those failed. It is not stored and has no revision. The next map is ready when it is ready on
every screen. The measuring tool needs no message.

## Consequences

- `PROTOCOL_VERSION` is 6.
- Migration 7 only adds `undo_steps`. The new fields are optional or have a default, so stored entities stay as they are.
  `version-6.json` was written by the program before this change, and a test reads it.
- Changing scene under the curtain now changes what is sent: the id of the next file, which is random.
- A monster that goes out of sight loses its picture in the turn order.
- Replacing the image of a scene with one of another size still deletes the exploration (note 0013), now with the GM's fog. The task on the fog
  must scale the covered cells or tell the GM, or what was covered would appear.
- Walls, lights and effects that follow nobody are still sent for the whole scene, like the image. The browser needs the first two to
  draw what is seen.
- A critical hit on a creature that is down counts as two failures in the rules. The command does not know it: the GM sets the second one.
