# 0004: Entity schemas

## Context

The server, the browser and the client-server messages share the stored entities. What the GM keeps
from the players must be easy to recognize, and a state that makes no sense must not be saved.

## Decision

**Reading.** `parseEntity(schema, input)` returns the entity or the errors, in the form of note 0002:
`{ code, path, params }`, at most 100. Unknown keys are errors. New codes:

| Code                | Meaning                                                                         |
| ------------------- | ------------------------------------------------------------------------------- |
| `bad_id`            | An id with characters other than letters, digits, `_` and `-`                   |
| `control_character` | A control character; multi-line texts may have newlines and tabs                |
| `blank_text`        | A name or a tip with nothing visible in it                                      |
| `bad_link`          | Not an http or https address                                                    |
| `bad_encoding`      | The exploration mask is not valid base64                                        |
| `duplicate_marker`  | The same condition, exhaustion or concentration twice, or two vital states      |
| `unknown_reference` | An active or default appearance, or the current turn, missing from its own list |

**Ids.** All use `idSchema`, whose characters keep paths and URLs out of the references to files.
Walls, openings, lights and zones keep the ids of the import file, which version 1 of the format
allows to be any text.

**References go one way.** The child holds the id of its parent: `campaignId` in scenes, creatures,
templates and sessions, `sceneId` in tokens and explorations. The parent has no list of its
children, so the two cannot disagree. Schemas check references only inside one entity; that another
entity exists is for the server to check.

**Creature and token.** Hit points, markers and appearances are in the creature; position, size and
`hidden` are in the token. The size of the active appearance, if any, replaces the one of the token
without changing it. A monster copies its template when it is created, and `templateId` only records
where it comes from.

**Status markers are one list.** It is a union on `type`, where `down`, `stable` and `dead` are three
types. Visibility and duration are the same for all, so hiding the GM's markers is one filter. That a
marker appears once is checked on the list. `down` and `stable` require 0 hit points; `dead` does not,
because exhaustion kills too. 0 hit points without a vital state is valid, because the GM can correct
what the program sets. Incapacitation and who sees for the party are computed from the conditions.

**Uses of a quick card** have a maximum, which a rest needs in order to restore them.

**Scene.** Its geometry follows the rules of the import file, so an imported file always fits. Ids
are unique across the lists, effects included. An effect can be centered outside the image.

**Effects.** A union on `type`, each with a shape, a position, a duration and possibly a creature. In
a `light` the shape is the area in bright light and `dim` is added to it, like the two radii of a
source. The duration is always explicit: `instant`, `rounds` or `until_removed`.

**Session.** The order of the `initiative` list is the turn order, whatever the results are. Round and
current creature are together in `turn`, which is absent outside combat. A
`result` is null while it is awaited.

**Tips** are all in the campaign. Those with the `general` scope are shown in every campaign of the
same owner.

**Exploration is a mask, not polygons.** One bit per cell, at most 1,048,576 cells. Adding what a
creature sees is an OR and manual fog clears bits, while a list of polygons would grow at every step.
Cells are measured in pixels of the image, so correcting the grid does not move them.

**For the GM only.** A creature is hidden when its token on the scene shown is `hidden`, and a monster
also when it has no token there. The players' view must leave out, or replace:

| Where                               | What                                                                                                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Campaign, creature, template, scene | `gmNotes`                                                                                                                                                    |
| Walls, openings, lights, zones      | `note` and `confidence`, which come from the import file                                                                                                     |
| Walls, openings                     | Secret doors, sent as walls, and the `id` of both: import ids are free text, and one such as `secret-door-1` gives the door away. The view needs neutral ids |
| Token                               | The whole token, if `hidden`                                                                                                                                 |
| Creature                            | `hitPoints`, `armorClass`, `speed`, `darkvision`, `initiativeBonus`, `quickCards`, `templateId`, markers with visibility `gm_only`                           |
| Creature                            | Every appearance except the active one, and the names of all                                                                                                 |
| Effect                              | `attachedCreatureId`, if that creature is hidden, and the position of the effect, which follows it                                                           |
| Session                             | Hidden creatures in `initiative`, and `turn.creatureId` when the current one is hidden                                                                       |
| Session                             | `sceneId` while the curtain is lowered and the GM prepares the next scene, with all that belongs to that scene                                               |
| User                                | `passwordHash` never leaves the server: `toPublicUser` makes the safe copy                                                                                   |

The name of a creature that is not hidden is public, because the turn order shows it.

`hidden` and `visibility` have no default, so forgetting one is an error and not a leak.

## Consequences

- Deleting a campaign deletes the general tips written in it.
- Healing a creature that is down must remove the marker in the same change.
- The engine decides the cell size, and must resample the mask if it changes it.
- `parseEntity` reads the whole input before counting the items of a list: the server must limit the
  size of a message.
