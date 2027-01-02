import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useBackend } from "../backend/context.tsx";
import { PasswordField, TextField } from "../components/fields.tsx";
import { Form, useForm } from "../components/form.tsx";
import { Page } from "../components/page.tsx";
import { useSession } from "./session.tsx";

/** The page shown after the login is decided by the address: see `App.tsx`. */
export function LoginPage({ hasEnded }: { hasEnded: boolean }) {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const { setUser } = useSession();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const form = useForm({
    send: () => requests.logIn({ name, password }),
    onDone: setUser,
    onError: ({ code }) => {
      if (code === "wrong_credentials") setPassword("");
    },
    fields: ["name", "password"],
    places: { wrong_credentials: "password" },
  });

  return (
    <Page title={t("account.logIn")}>
      {hasEnded && (
        <p className="notice" role="status">
          {t("account.sessionEnded")}
        </p>
      )}
      <Form form={form} submitLabel={t("account.logIn")}>
        <TextField
          label={t("account.name")}
          value={name}
          onChange={setName}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          error={form.errorOf("name")}
        />
        <PasswordField
          label={t("account.password")}
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          required
          error={form.errorOf("password")}
        />
      </Form>
    </Page>
  );
}
