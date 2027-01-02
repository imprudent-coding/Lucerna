import { nextAppearance } from "../../creatures/model.ts";
import { Thumbnail } from "../../creatures/Thumbnail.tsx";
import type { TokenAction } from "../../extensions.ts";
import type { Gm } from "../../gm-context.ts";

const wear = ({ send }: Gm, creatureId: string, appearanceId: string) =>
  void send({ type: "set_active_appearance", creatureId, appearanceId });

/** All the appearances in the menu, and a key that goes to the next one. */
export default {
  id: "appearance",
  order: 20,
  name: (t) => t("gm.tokens.nextAppearance"),
  keys: ["A"],
  isFor: ({ creature }) => creature.appearances.length > 1,
  choices: (gm, { creature }) =>
    creature.appearances.map(({ id, name, imageId }) => ({
      label: name,
      icon: <Thumbnail imageId={imageId} name={creature.name} kind={creature.kind} />,
      isChecked: id === creature.activeAppearanceId,
      run: () => wear(gm, creature.id, id),
    })),
  run: (gm, { creature }) => {
    const next = nextAppearance(creature);
    if (next !== undefined) wear(gm, creature.id, next);
  },
} satisfies TokenAction;
