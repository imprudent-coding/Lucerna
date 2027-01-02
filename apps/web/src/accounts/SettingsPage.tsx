import { languageSchema, type Language } from "@lucerna/schema";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useBackend } from "../backend/context.tsx";
import { Button } from "../components/buttons.tsx";
import { ConfirmDialog } from "../components/dialogs.tsx";
import { NewPasswordField, PasswordField, Select } from "../components/fields.tsx";
import { Form, useForm } from "../components/form.tsx";
import { useNotify } from "../components/notifications.tsx";
import { useBusy } from "../components/use-busy.ts";
import { forgetLanguage } from "../i18n/language.ts";
import { useSession, useUser } from "./session.tsx";
import { UserPage } from "./UserPage.tsx";

/** What users do with their own account. */
export function SettingsPage() {
  const { t } = useTranslation();
  return (
    <UserPage title={t("settings.title")} current="settings">
      <div className="sections">
        <LanguageChoice />
        <PasswordChange />
        <Logout />
      </div>
    </UserPage>
  );
}

const FROM_BROWSER = "browser";

function LanguageChoice() {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const { updateUser } = useSession();
  const user = useUser();
  const notify = useNotify();

  const [isBusy, run] = useBusy();

  const change = async (language: Language | null) => {
    const result = await requests.changeOwnAccount({ language });
    if (!result.ok) return notify.error(result.error);
    // Otherwise the choice made in the login page would count more than the browser.
    if (language === null) forgetLanguage();
    updateUser(result.value);
  };

  return (
    <section>
      <h2>{t("language.label")}</h2>
      <Select<Language | typeof FROM_BROWSER>
        label={t("settings.language")}
        hint={t("settings.languageHint")}
        value={user.language ?? FROM_BROWSER}
        options={[
          { value: FROM_BROWSER, label: t("settings.fromBrowser") },
          ...languageSchema.options.map((language) => ({
            value: language,
            label: t("language.name", { lng: language }),
          })),
        ]}
        isBusy={isBusy}
        onChange={(value) => run(() => change(value === FROM_BROWSER ? null : value))}
      />
    </section>
  );
}

function PasswordChange() {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const user = useUser();
  const notify = useNotify();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const form = useForm({
    send: () => requests.changeOwnPassword({ currentPassword, newPassword }),
    onDone: () => {
      setCurrentPassword("");
      setNewPassword("");
      notify.info(t("settings.passwordChanged"));
    },
    fields: ["currentPassword", "newPassword"],
    places: { wrong_password: "currentPassword" },
  });

  return (
    <section>
      <h2>{t("account.password")}</h2>
      <p>{t("settings.passwordHelp")}</p>
      <Form form={form} submitLabel={t("settings.changePassword")}>
        {/* Tells password managers whose password this is. */}
        <input type="text" value={user.name} autoComplete="username" readOnly hidden />
        <PasswordField
          label={t("settings.currentPassword")}
          value={currentPassword}
          onChange={setCurrentPassword}
          autoComplete="current-password"
          required
          error={form.errorOf("currentPassword")}
        />
        <NewPasswordField
          label={t("settings.newPassword")}
          value={newPassword}
          onChange={setNewPassword}
          error={form.errorOf("newPassword")}
        />
      </Form>
    </section>
  );
}

function Logout() {
  const { t } = useTranslation();
  const { logOut } = useSession();
  const notify = useNotify();
  const [isAsking, setIsAsking] = useState(false);

  const [isBusy, run] = useBusy();

  const leave = async () => {
    const result = await logOut();
    if (!result.ok) notify.error(result.error);
  };

  return (
    <section>
      <h2>{t("settings.access")}</h2>
      <p>{t("settings.accessHelp")}</p>
      <div className="actions">
        <Button isBusy={isBusy} onClick={() => run(leave)}>
          {t("account.logOut")}
        </Button>
        <Button kind="danger" isBlocked={isBusy} onClick={() => setIsAsking(true)}>
          {t("settings.logOutEverywhere")}
        </Button>
      </div>
      {isAsking && (
        <ConfirmDialog
          title={t("settings.confirmLogOut")}
          confirmLabel={t("settings.logOutEverywhere")}
          onConfirm={() => logOut("everywhere")}
          onClose={() => setIsAsking(false)}
        >
          <p>{t("settings.confirmLogOutHelp")}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
