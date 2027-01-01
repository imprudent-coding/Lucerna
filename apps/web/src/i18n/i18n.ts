import type { Language } from "@lucerna/schema";
import { createInstance, type i18n } from "i18next";
import en from "./en.json";
import it from "./it.json";
import { saveLanguage } from "./language.ts";

// Makes the compiler reject a key that does not exist.
declare module "i18next" {
  interface CustomTypeOptions {
    resources: { translation: typeof en };
  }
}

export function createI18n(language: Language): i18n {
  const instance = createInstance();
  void instance.init({
    lng: language,
    fallbackLng: "en",
    resources: { en: { translation: en }, it: { translation: it } },
    // The texts are bundled, so the instance is ready when this function returns.
    initAsync: false,
    // React already escapes what it renders.
    interpolation: { escapeValue: false },
  });
  return instance;
}

/** Keeps the language and the title of the page equal to those of the interface. */
export function syncDocument(i18n: i18n): void {
  const update = () => {
    document.documentElement.lang = i18n.language;
    document.title = i18n.t("app.title");
  };
  update();
  i18n.on("languageChanged", update);
}

export async function chooseLanguage(i18n: i18n, language: Language): Promise<void> {
  saveLanguage(language);
  await i18n.changeLanguage(language);
}
