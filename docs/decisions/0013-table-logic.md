# 0013: Table logic

## Context

The server and the public preview must apply the same commands in the same way. Note 0006 has the
messages, and note 0012 how the server saves what changed. What a command does was not written yet.

## Decision

### Where it lives

`packages/table` applies a command to the state of a table. It depends on `@lucerna/schema` only, and has
no clock, randomness, DOM or Node. `packages/schema` keeps the shape of the data and of the messages, and
`toPlayersView`. It is not in `packages/engine`, which is geometry and does not bring zod with it.

### The state

`TableState` is the `GameState` of note 0006 plus three lists: all the `scenes`, the `monsterTemplates`
and the `explorations` of the campaign, because the GM also prepares scenes that are not shown.
`scene` and `exploration` are always those of `session.sceneId` in the lists. The server makes it from
`loadGameState` and from `listEntities` for the three lists, in one read transaction.

### The result

`applyCommand(state, command, context)` returns the new state, `changes` and `createdIds`, or a protocol
error. The command comes from `parseCommand`, and the role was checked with `canSend`.

- **`changes`** has the form that `saveChanges` takes: whole entities, new or changed, and the ids of those
  deleted. It lists the consequences too, with the rules of note 0012, so the storage finds nothing to add.
  Anything that stays as it was is not listed.
- **Identity.** What is not in `changes` is the same object in the new state. A command that changes nothing
  returns the same state and empty `changes`: there is nothing to save or send.
- **`applyChanges(state, changes)`** makes the new state. A client that receives changes uses it too.
- Every changed entity is checked against its schema. If a limit is exceeded, the error is `invalid_message`
  with the errors of note 0002, whose paths are inside the entity.

Commands not supported yet are refused with `not_applicable` and `reason: "not_supported"`:
`set_vision_mode`, `apply_damage`, `apply_healing`, `add_marker`, `remove_marker`, `next_turn` and
`reorder_initiative`. Doors, ambient light and the curtain already work.

### Ids and images come from the context

- **`newId`.** The client does not choose ids: one could overwrite an entity, or be telling, as ids of tokens
  and creatures reach the players. An id already in use is discarded and asked for again. The caller must
  give random ids, such as `crypto.randomUUID()`. The client learns the new ids from `createdIds`.
- **`findImage`** gives the size of an uploaded image. It must answer only for images that the owner of the
  campaign can use: otherwise a command could put the image of another GM on the players' screen. So sizes
  are never taken from the client.

### Rules that the specification leaves open

- **Grid.** Correcting it changes only the grid. All the rest is in pixels of the image.
- **Another image.** With the same proportions, all that is on the map is scaled, tokens, effects and framing
  included, using `rescaleScene` and `scaleBetween`. With other proportions it is another drawing: it is
  refused if the scene has walls, openings, lights, zones or effects. What was explored is forgotten when the size
  changes, because its cells are whole pixels.
- **Framing** is in the session, in pixels, cut to the image. Showing another scene removes it. The command
  names the scene, so that a late one does not frame another map.
- **Order of the scenes** is a number in the scene, since references go from child to parent (note 0004).
- **Secret doors.** `set_door_state` refuses them, and `reveal_secret_door` turns one into a closed door.
- **NPCs** have no kind of their own. One is a `monster`, unless the players must see what it sees: then it is a
  `character`.
- **Names with numbers.** Monsters from a template continue from the highest number in use. A copy of "Mira" is
  "Mira 2". Copies have all their hit points and no markers.
- **A new maximum of hit points** keeps an unhurt creature unhurt, so it does not appear wounded.

### The players' screen

`playersView(state)` is what to send. Until phase 4 it calls `toPlayersView` as if the vision mode were
`everything` and nothing were explored, whatever is stored.

`playersFileIds(view)` lists the files that the screen can load: the map shown, the active images of the
creatures in the view, the videos of visible effects, or only the illustration while the curtain is lowered.
It reads the view and not the state, so it cannot allow more than what was sent. In phase 4, while the
screen is frozen, it must be given the last view of the table.

## For the synchronization

Measured on 20 scenes of 500 wall segments, 300 creatures with three quick cards and 300 tokens:

| Message                    | JSON   | Compressed |
| -------------------------- | ------ | ---------- |
| Whole state                | 706 kB | 126 kB     |
| Changes: a token moved     | 0.2 kB | 0.2 kB     |
| Changes: a creature edited | 1.4 kB | 0.5 kB     |
| Changes: a grid corrected  | 11 kB  | 3.4 kB     |
| View of the players        | 10 kB  | 3.1 kB     |

Recommended: **differences to the GM, whole views to the players.** Sending the whole state after each
move would take about half a second on a 10 Mbit/s line.

1. On connection, send the whole state with the revision of note 0012.
2. After each saved command, send `changes` with the new revision to every GM window, the one that
   sent the command too. Each applies them with `applyChanges`.
3. If a window misses a revision, it asks for the whole state. There is no history of changes to keep.
4. Make the view again and send it whole, only if its JSON is different.

`state` and `changes` in `gm-messages.ts` already have these forms. The revision is for that task to add.

## Consequences

- To add a command, follow note 0006, then add what it does to `handlers.ts`: without it, it does not
  compile.
- `PROTOCOL_VERSION` must become 2 by the rule of note 0006, as the messages to the GM and the commands have
  changed. It is still 1, because tests of the server have the number written in them. No client or server has
  exchanged a command with version 1 yet, so it is enough to raise it with the synchronization, which is the
  first to do so.
- The number in the name of a visible monster can suggest how many others there are. The GM can rename them.
- `packages/table/test/sequences.test.ts` applies long random sequences of commands. After each it checks the
  schemas, the references, and that nothing secret is in the view.
