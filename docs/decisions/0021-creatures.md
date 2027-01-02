# 0021: Creatures and their pictures

## Context

The GM makes characters, monsters and templates, gives them pictures and places their tokens. The commands of
note 0013 do nearly all of it, but the specification and the schema leave some questions open.

## Decision

### One list

The "Creatures" panel replaces the one of the tokens. It has all the creatures of the campaign and marks those
on the map shown. A creature is placed once on a scene: if it is there already, the panel does not offer it again.
Choosing it selects its token, and the opposite.

### What the schema does not have

- **Size.** A creature has none. It is the size of its default appearance, or one square. It is also given to the
  tokens, so the appearances without a size follow it. When another appearance becomes the default one,
  it first receives this size.
- **No picture.** An appearance must have an image. So a creature without one gets its initials, drawn in the
  browser as on the map and uploaded like any picture. Its appearance has a fixed name, "Initials" or "Iniziali". This name is
  how the program finds it again: to draw it again when the creature gets another name, and to replace it with the first
  real picture. An image that is optional in the schema would be simpler, and would make this unnecessary.
- **A secret name.** The name reaches the players, whole. There is no other one, so the forms say it beside the field.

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

It has no question, but a notification that puts it back for 20 seconds. The token put back has a new id.

### For the next tasks

An action of a token can have `keys`, for the selected token, and `choices`, more entries in the menu. `notify.info`
can have a button. `getState` of `useGm()` has the state after the last answer, before it is rendered.

## Consequences

- Each monster of a template without a picture has its own initials, so adding 100 uploads 100 small images.
- An appearance that the GM calls "Initials" is taken for a generated one.
- Changing a size or the default appearance can take several commands. If one is refused, those before it stay.
