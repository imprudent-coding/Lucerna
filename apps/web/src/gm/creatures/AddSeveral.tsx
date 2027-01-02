import { MAX_COPIES, type MonsterTemplate } from "@lucerna/schema";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CommandInput } from "../../backend/backend.ts";
import { NumberField } from "../../components/fields.tsx";
import { Form, useForm } from "../../components/form.tsx";
import { useNotify } from "../../components/notifications.tsx";
import { useGm } from "../gm-context.ts";
import { useCreatureCommands } from "./use-creature-commands.ts";

/** Makes some monsters, and can ask at once where to put them. */
export function AddSeveral({
  template,
  onClose,
}: {
  template: MonsterTemplate;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const notify = useNotify();
  const { scene, send, creatures } = useGm();
  const { redrawInitials } = useCreatureCommands();
  const [count, setCount] = useState<number | null>(3);
  const [isVaried, setIsVaried] = useState(true);
  const [isPlaced, setIsPlaced] = useState(true);
  const { name, appearances } = template;

  const form = useForm({
    send: async () => {
      const answer = await send(
        {
          type: "create_monsters_from_template",
          templateId: template.id,
          count: count ?? 1,
        },
        { isSilent: true },
      );
      // The monsters are there: trying again after an error in what follows would make others.
      if (answer.ok) await tellApart(answer.value.createdIds);
      return answer;
    },
    onDone: ({ createdIds }) => {
      onClose();
      if (isPlaced && scene) creatures.place(createdIds);
    },
    fields: ["count"],
  });

  const tellApart = async (ids: readonly string[]) => {
    if (isVaried && appearances.length > 1) {
      const commands = ids.flatMap((creatureId, index): CommandInput[] => {
        const appearance = appearances[index % appearances.length];
        if (!appearance || appearance.id === template.defaultAppearanceId) return [];
        return [{ type: "set_active_appearance", creatureId, appearanceId: appearance.id }];
      });
      // Together, because each answer draws the whole page again.
      await Promise.all(commands.map((command) => send(command)));
    }
    for (const id of ids) {
      const answer = await redrawInitials(id);
      if (!answer.ok) return notify.error(answer.error);
    }
  };

  return (
    <Form form={form} submitLabel={t("gm.creatures.addSeveralSubmit")} onCancel={onClose}>
      <NumberField
        label={t("gm.creatures.count")}
        hint={t("gm.creatures.countHint", { name })}
        value={count}
        onChange={setCount}
        error={form.errorOf("count")}
        required
        step={1}
        min={1}
        max={MAX_COPIES}
      />
      {appearances.length > 1 && (
        <label className="check">
          <input
            type="checkbox"
            checked={isVaried}
            onChange={({ target }) => setIsVaried(target.checked)}
          />
          {t("gm.creatures.varied", { count: appearances.length })}
        </label>
      )}
      {scene && (
        <label className="check">
          <input
            type="checkbox"
            checked={isPlaced}
            onChange={({ target }) => setIsPlaced(target.checked)}
          />
          {t("gm.creatures.thenPlace")}
        </label>
      )}
    </Form>
  );
}
