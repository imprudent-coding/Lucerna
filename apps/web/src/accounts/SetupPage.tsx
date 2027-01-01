import { useState, type SubmitEvent } from "react";
import { useTranslation } from "react-i18next";
import type { BackendError } from "../backend/backend.ts";
import { useBackend } from "../backend/context.tsx";
import { Button } from "../components/buttons.tsx";
import { useErrorText } from "../components/error-text.ts";
import { TextField } from "../components/fields.tsx";
import { Page } from "../components/page.tsx";
import { useSession } from "./session.tsx";

/** Creates the administrator at the first start. */
export function SetupPage() {
  const { t } = useTranslation();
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
    const result = await requests.setUp({ code, name, password });
    setIsBusy(false);
    if (result.ok) setUser(result.value);
    else setError(result.error);
  };

  const textOf = (isHere: boolean) => (error && isHere ? errorText(error) : undefined);
  const isAboutCode = error?.code === "wrong_setup_code";
  const isAboutPassword = error?.code === "password_too_short";
  const isAboutName = error?.code === "invalid_message";
  const isOther = !isAboutCode && !isAboutPassword && !isAboutName;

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
          error={textOf(isAboutCode)}
        />
        <TextField
          label={t("account.name")}
          value={name}
          onChange={setName}
          autoComplete="username"
          required
          error={textOf(isAboutName)}
        />
        <TextField
          label={t("account.password")}
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          required
          error={textOf(isAboutPassword || isOther)}
        />
        <Button type="submit" kind="primary" isBusy={isBusy}>
          {t("account.setup.submit")}
        </Button>
      </form>
    </Page>
  );
}
