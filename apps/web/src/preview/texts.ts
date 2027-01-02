import { languageSchema } from "@lucerna/schema";
import type { i18n } from "i18next";

/** Where the texts of the two screens speak of a server or of pages that the preview does not have. */
export function replaceTexts(i18n: i18n): void {
  for (const language of languageSchema.options) {
    const t = i18n.getFixedT(language);
    const replace = (key: string, text: string) =>
      i18n.addResource(language, "translation", key, text);
    replace("campaigns.title", t("preview.startPage"));
    replace("gm.scenes.uploading", t("preview.preparing"));
    // With the place for the name as it is.
    replace("gm.creatures.uploading", t("preview.preparingNamed", { name: "{{name}}" }));
    replace("players.noAnswer", t("preview.noGm"));
  }
}
