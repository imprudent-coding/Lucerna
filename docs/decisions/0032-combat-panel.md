# 0032: Combat panel

## Context

Notes 0013 and 0027 have the commands of combat. Their interface is made by several tasks: this one has the order and the turn,
the next ones add hit points, markers and quick cards to the same panel. They must work in separate files.

## Decision

### Adding to the panel

`gm/combat/parts/<id>/index.tsx` exports by default a `CombatPart`, found like the tools of note 0016. Each place is optional:

- `Row`: under the name in the row of each creature of the order;
- `Turn`: about the creature whose turn it is, over the order;
- `Selected`: under the order, for the creatures in `creatures.selectedIds` of `useGm()`. A click on a name selects its token, and
  Shift adds others, as in the "Creatures" panel.

The names of the markers are in `markers` of the translations.

`useCombat()` has the actions and what the panel, the map and the keys share. They belong to the page, so N, B and Ctrl+Z
work with any panel open, but not while the map is being edited.

### The turn stays with its creature

Moving a creature never passes the turn, because the GM can be correcting a mistake. So a move can take the turn of this round away from
someone, or give another one. The panel names them while the creature is being moved, and a message with "Undo" does after it.

A typed result or a roll that moves a creature across the turn gives the same message.

The order is sent once, when the creature is left. While it moves, the window remembers the creature that comes after it, so that
another window can change the order in the meantime.

### What the players know

The panel reads the order and the turn of the players from `toPlayersView`, without the geometry. A second copy of the rules could say that
a monster is hidden when it is not.

### News

`lastStep` has only what the last command caused, and the next one would hide it. Each window keeps what expired and the concentration checks
until the GM dismisses them, or the step is undone. After a reload only those of the last step are there. Without the
panel they are over the map.

### The map

The window that passes the turn goes to the creature if it is out of view. Other windows stay where they are, as someone can be
working there.

### The players' screen

The order is beside the map and not over it. The map is smaller during a combat, but no part of it is covered. At most 15 rows are
shown, those around the turn, so that they can be read from a distance. There is no order before the first turn that the
players can see.

## Consequences

- The button to undo names the command and the creatures. It cannot say how much damage there was, because `lastStep` does not have the
  amount.
- Ending the combat asks nothing: the message and the panel have "Undo".
