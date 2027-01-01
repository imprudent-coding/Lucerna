import { languageSchema, type Language } from "@lucerna/schema";
import { useTranslation } from "react-i18next";
import { useBackend } from "../backend/context.tsx";
import { MenuButton } from "../components/menu.tsx";
import { useNotify } from "../components/notifications.tsx";
import { chooseLanguage } from "../i18n/i18n.ts";
import { useSession, useUser } from "./session.tsx";

/** The language and the logout, in the corner of every page of the GM. */
export function AccountMenu() {
  const { t, i18n } = useTranslation();
  const { requests } = useBackend();
  const { setUser, logOut } = useSession();
  const user = useUser();
  const notify = useNotify();

  const changeLanguage = async (language: Language) => {
    void chooseLanguage(i18n, language);
    const result = await requests.changeLanguage(language);
    if (result.ok) setUser(result.value);
    else notify.error(result.error);
  };

  return (
    <MenuButton
      label={t("account.menu", { name: user.name })}
      items={[
        ...languageSchema.options.map((language) => ({
          label: t("language.name", { lng: language }),
          isChecked: i18n.language === language,
          onSelect: () => void changeLanguage(language),
        })),
        {
          label: t("account.logOut"),
          onSelect: () =>
            void logOut().then((result) => {
              if (!result.ok) notify.error(result.error);
            }),
        },
      ]}
    >
      {user.name}
    </MenuButton>
  );
}
