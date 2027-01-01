import { useState, type SubmitEvent } from "react";
import { useTranslation } from "react-i18next";
import type { BackendError } from "../backend/backend.ts";
import { useBackend } from "../backend/context.tsx";
import { Button } from "../components/buttons.tsx";
import { useErrorText } from "../components/error-text.ts";
import { TextField } from "../components/fields.tsx";
import { Page } from "../components/page.tsx";
import { useSession } from "./session.tsx";

/** The page shown after the login is decided by the address: see `App.tsx`. */
export function LoginPage() {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const { setUser } = useSession();
  const errorText = useErrorText();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<BackendError | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    setIsBusy(true);
    setError(null);
    const result = await requests.logIn({ name, password });
    setIsBusy(false);
    if (result.ok) return setUser(result.value);
    setError(result.error);
    setPassword("");
  };

  return (
    <Page title={t("account.logIn")}>
      <form className="form" onSubmit={(event) => void submit(event)}>
        <TextField
          label={t("account.name")}
          value={name}
          onChange={setName}
          autoComplete="username"
          required
        />
        <TextField
          label={t("account.password")}
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          required
          error={error ? errorText(error) : undefined}
        />
        <Button type="submit" kind="primary" isBusy={isBusy}>
          {t("account.logIn")}
        </Button>
      </form>
    </Page>
  );
}
