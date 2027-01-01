import { languageSchema } from "@lucerna/schema";
import { useTranslation } from "react-i18next";
import { chooseLanguage } from "./i18n/i18n.ts";

export function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  return (
    <div role="group" aria-label={t("language.label")} className="language-switch">
      {languageSchema.options.map((language) => (
        <button
          key={language}
          type="button"
          lang={language}
          aria-pressed={i18n.language === language}
          onClick={() => void chooseLanguage(i18n, language)}
        >
          {t("language.name", { lng: language })}
        </button>
      ))}
    </div>
  );
}
