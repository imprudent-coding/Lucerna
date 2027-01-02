import type { TFunction } from "i18next";
import type { Mark } from "./icons.ts";

/** "Exhaustion 3" has its level. */
export function markName(t: TFunction, mark: Mark): string {
  switch (mark.type) {
    case "condition":
      return t(`markers.${mark.condition}`);
    case "custom":
      return mark.name;
    case "exhaustion":
      return t("markers.exhaustionLevel", { level: mark.level });
    default:
      return t(`markers.${mark.type}`);
  }
}

/** What it does, in short, for the GM. Nothing for a custom one, which only the GM knows. */
export function reminderOf(t: TFunction, mark: Mark): string | null {
  switch (mark.type) {
    case "condition":
      return t(`markers.reminders.${mark.condition}`);
    case "custom":
    case "wounded":
      return null;
    default:
      return t(`markers.reminders.${mark.type}`);
  }
}
