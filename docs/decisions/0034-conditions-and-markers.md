# 0034: Hit points, conditions and markers

## Context

Notes 0013 and 0027 have the rules and the commands, and note 0032 the places of the combat panel. The GM must use them
while talking, and the players must read the result from a sofa.

## Decision

### Hit points

`-8` is damage, `+5` healing and `12` the exact value, for one creature only. Only Enter applies them: a field
that is left must not give a blow. Who dies, falls, becomes stable or gets up is said, with an undo. Ordinary damage
is not, as the row and the undo button show it. `lastStep` has `amount` for this. The protocol keeps its version, because
a page from before ignores the new field.

### Markers

- A click adds a marker to all the selected creatures, or takes it away if they all have it. After the first letters, a
  number is the duration, or the level of exhaustion.
- The duration is for one marker. "Only me" stays on until it is taken off, because what the players saw cannot be taken back.
- They work outside the combat too. Without the combat panel, X and Z open the same parts in a box over the map.
- The warning about the view uses `listWatchers`, as the players' view does.

### Icons

`apps/web/src/markers` has the paths, drawn for Lucerna, for the page and for the graphics card. Each icon differs in shape and not only in
color. What only the GM sees has the colors the other way round and a dashed border.

A token shows four and a counter. From the most serious: dead, down, stable, unconscious, petrified, paralyzed, stunned, incapacitated,
blinded, restrained, frightened, exhaustion, charmed, grappled, poisoned, invisible, prone, custom, deafened, wounded, concentration. At 0 hit
points, unconscious and prone are left out, as the state already says them.

The token itself changes too. Prone, it is flat. At 0 hit points it is also dark, with a heartbeat across it if it is down, and a cross if it is
dead.

`MapView.markTokens` gives the state apart from the model of the map. The GM's comes from the creatures, and the players' only from their view.

### Reminders

They are written for Lucerna in both languages, not taken from the SRD, so there is nothing to attribute.

## Consequences

- The players' screen shows who is wounded if the view says it, but nothing sets `showWounded` yet: the API of the campaigns does not have it.
- A new marker needs its icon, its place in the order, its name and its reminder.
