# 0021: Creatures and their pictures

## Context

The GM makes characters, monsters and templates, gives them pictures and places their tokens. The commands of
note 0013 do nearly all of it, but the specification and the schema leave some questions open.

## Decision

### One list

The "Creatures" panel replaces the one of the tokens. It has all the creatures of the campaign and marks those
on the map shown. A creature is placed once on a scene: if it is there already, the panel does not offer it again.
Choosing it selects its token, and the opposite.

`place_tokens` enforces it, because two windows can place at the same time: if one of the creatures is already there, it
refuses all of them with `already_placed`. Tokens stored before with the same creature still load, and can be removed.
At most 500 go together, so with more the panel offers the first ones, and then the others.

### Size

A creature and a template have a size in squares, the same number as a token and an appearance. The names of the 2014
rules are only in the interface: half a square for Tiny, one for Small and Medium, then 2, 3 and 4. Without one it is a
square, also for what was stored before.

- **On the map** the size of the active appearance wins, and otherwise that of the token counts.
- **A new token** has the size of its creature.
- **When the size of a creature changes**, `edit_creature` also changes its tokens, on every scene. A token with another
  size was resized on purpose, and stays as it is. Those that change go to the nearest place on the grid and inside the map;
  the old size gives back the old place, except at the border. An appearance with its own size also goes on as before: the new size is seen
  when another one is active.
- **Whatever changes the size on the map** follows the same rule: `set_token_size`, another active appearance, and an active one
  that is resized or removed.
- A change in a template is for the next monsters only.

### Pictures and names

- **No picture.** The `imageId` of an appearance is optional. Without it the map, the players' screen and the panel draw the
  initials of the name. `edit_appearance` with null takes a picture away. A creature always has at least one appearance; the
  first picture goes to it, if it has none.
- **A secret name.** The name reaches the players, whole. There is no other one, so the forms say it beside the field.
- The players learn nothing more: an active appearance without an image names no file, and the size that they receive
  is still only the one on the map.
- `PROTOCOL_VERSION` is 3, because a page of the version before refuses creatures with a size.

### First visibility

The specification does not say it: new tokens of monsters are hidden and those of characters are visible. An
enemy shown too early cannot be taken back. The message while placing says it, the panel and the map mark the hidden ones, and
H or the menu of the token shows them.

### Placing

It is a state of the page that takes the place of the active tool. A click, Enter or the end of a drag from
the panel ends it. Without the pointer on the map, the middle of the view counts, so the arrow keys choose the
place. Each token takes the nearest square that is free. Walls are not considered.

The drag uses pointer events, not the one of the browser: Firefox does not start it from a button, and the map could not
show the place. With a finger a drag scrolls the list, and the button remains.

### Removing a token

It has no question, but a notification that puts it back for 20 seconds. The token put back has a new id, and the size that
its creature has now, unless it was resized on purpose. The notification goes away when the creature is placed there again,
or when the creature or the scene is deleted.

### Several tokens together

`set_tokens_hidden` hides or shows several tokens, all or none, so the players see one change.

### For the next tasks

An action of a token can have `keys`, for the selected token, and `choices`, more entries in the menu. `notify.info`
can have a button. `getState` of `useGm()` has the state after the last answer, before it is rendered.

## Consequences

- There is no secret name for a monster, until the schema has one.
