import { languageSchema, type Language } from "@lucerna/schema";
import { useTranslation } from "react-i18next";
import { useBackend } from "../backend/context.tsx";
import { MenuButton } from "../components/menu.tsx";
import { useNotify } from "../components/notifications.tsx";
import { useBusy } from "../components/use-busy.ts";
import { navigate } from "../routes.ts";
import { useSession, useUser } from "./session.tsx";

/** What users do with their own account, in the corner of every page of the GM. */
export function AccountMenu() {
  const { t, i18n } = useTranslation();
  const { requests } = useBackend();
  const { updateUser, logOut } = useSession();
  const user = useUser();
  const notify = useNotify();

  const [isBusy, run] = useBusy();

  const changeLanguage = async (language: Language) => {
    const result = await requests.changeOwnAccount({ language });
    if (result.ok) updateUser(result.value);
    else notify.error(result.error);
  };

  return (
    <MenuButton
      isBusy={isBusy}
      label={t("account.menu", { name: user.name })}
      items={[
        { label: t("settings.title"), onSelect: () => navigate({ page: "settings" }) },
        ...(user.role === "administrator"
          ? [{ label: t("users.title"), onSelect: () => navigate({ page: "users" }) }]
          : []),
        ...languageSchema.options.map((language) => ({
          label: t("language.name", { lng: language }),
          isChecked: i18n.language === language,
          onSelect: () => run(() => changeLanguage(language)),
        })),
        {
          label: t("account.logOut"),
          onSelect: () =>
            run(async () => {
              const result = await logOut();
              if (!result.ok) notify.error(result.error);
            }),
        },
      ]}
    >
      <span className="user-name">{user.name}</span>
    </MenuButton>
  );
}
