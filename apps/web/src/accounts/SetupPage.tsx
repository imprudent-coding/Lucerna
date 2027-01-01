import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, type Language } from "@lucerna/schema";
import { useState, type SubmitEvent } from "react";
import { useTranslation } from "react-i18next";
import type { BackendError } from "../backend/backend.ts";
import { useBackend } from "../backend/context.tsx";
import { Button } from "../components/buttons.tsx";
import { useErrorText } from "../components/error-text.ts";
import { TextField } from "../components/fields.tsx";
import { Page } from "../components/page.tsx";
import { ErrorPage } from "../components/states.tsx";
import { useSession } from "./session.tsx";

/** Creates the administrator at the first start. */
export function SetupPage({ isConfigured }: { isConfigured: boolean }) {
  const { t, i18n } = useTranslation();
  const { requests } = useBackend();
  const { setUser } = useSession();
  const errorText = useErrorText();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<BackendError | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    setIsBusy(true);
    setError(null);
    const result = await requests.setUp({
      code,
      name,
      password,
      language: i18n.language as Language,
    });
    setIsBusy(false);
    if (result.ok) setUser(result.value);
    else setError(result.error);
  };

  if (!isConfigured) {
    const message = errorText({ code: "setup_not_configured", params: {} });
    return <ErrorPage title={t("account.setup.title")} message={message} />;
  }

  const place = fieldOf(error);
  const textOf = (field: Field) => (error && place === field ? errorText(error) : undefined);

  return (
    <Page title={t("account.setup.title")}>
      <p>{t("account.setup.intro")}</p>
      <form className="form" onSubmit={(event) => void submit(event)}>
        <TextField
          label={t("account.setup.code")}
          hint={t("account.setup.codeHint")}
          value={code}
          onChange={setCode}
          autoComplete="off"
          required
          error={textOf("code")}
        />
        <TextField
          label={t("account.name")}
          value={name}
          onChange={setName}
          autoComplete="username"
          required
          error={textOf("name")}
        />
        <TextField
          label={t("account.password")}
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          hint={t("account.passwordHint", { min: MIN_PASSWORD_LENGTH })}
          maxLength={MAX_PASSWORD_LENGTH}
          required
          error={textOf("password")}
        />
        <Button type="submit" kind="primary" isBusy={isBusy}>
          {t("account.setup.submit")}
        </Button>
      </form>
    </Page>
  );
}

type Field = "code" | "name" | "password";

/** Where to show an error. What is about no field goes under the last one, beside the button. */
function fieldOf(error: BackendError | null): Field {
  if (error?.code === "wrong_setup_code") return "code";
  const place = error?.code === "invalid_message" ? error.params.errors[0]?.path[0] : undefined;
  return place === "code" || place === "name" ? place : "password";
}
