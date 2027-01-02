import type { Language } from "@lucerna/schema";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useBackend } from "../backend/context.tsx";
import { Button } from "../components/buttons.tsx";
import { NewPasswordField, TextField } from "../components/fields.tsx";
import { Form, useForm } from "../components/form.tsx";
import { Page } from "../components/page.tsx";
import { useSession } from "./session.tsx";

/** As in the README: what to run in the folder of the program. */
const COMMANDS = `echo "LUCERNA_SETUP_CODE=$(openssl rand -hex 16)" >> .env
docker compose up -d`;

export function SetupPage({ isConfigured }: { isConfigured: boolean }) {
  return isConfigured ? <CreateAdministrator /> : <MissingCode />;
}

function CreateAdministrator() {
  const { t, i18n } = useTranslation();
  const { requests } = useBackend();
  const { setUser, reload } = useSession();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const form = useForm({
    send: () => requests.setUp({ code, name, password, language: i18n.language as Language }),
    onDone: setUser,
    onError: (error) => {
      // This page cannot do anything any more.
      if (error.code === "setup_done" || error.code === "setup_not_configured") reload();
    },
    fields: ["code", "name", "password"],
    places: { wrong_setup_code: "code" },
  });

  return (
    <Page title={t("account.setup.title")}>
      <p>{t("account.setup.intro")}</p>
      <Form form={form} submitLabel={t("account.setup.submit")}>
        <TextField
          label={t("account.setup.code")}
          hint={t("account.setup.codeHint")}
          value={code}
          onChange={setCode}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          error={form.errorOf("code")}
        />
        <TextField
          label={t("account.name")}
          value={name}
          onChange={setName}
          autoComplete="username"
          required
          error={form.errorOf("name")}
        />
        <NewPasswordField
          label={t("account.password")}
          value={password}
          onChange={setPassword}
          error={form.errorOf("password")}
        />
      </Form>
    </Page>
  );
}

function MissingCode() {
  const { t } = useTranslation();
  const { reload } = useSession();
  return (
    <Page title={t("account.setup.title")}>
      <p>{t("account.setup.missing")}</p>
      <ol className="steps">
        <li>
          {t("account.setup.addCode")}
          <pre>
            <code>{COMMANDS}</code>
          </pre>
        </li>
        <li>{t("account.setup.readCode")}</li>
        <li>{t("account.setup.comeBack")}</li>
      </ol>
      <Button kind="primary" onClick={reload}>
        {t("account.setup.checkAgain")}
      </Button>
    </Page>
  );
}
