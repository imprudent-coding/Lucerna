import type { TokenAction } from "../../extensions.ts";

export default {
  id: "edit",
  order: 30,
  name: (t) => t("gm.creatures.edit"),
  keys: ["E"],
  run: ({ creatures }, { creature }) => creatures.openDialog({ action: "edit", id: creature.id }),
} satisfies TokenAction;
