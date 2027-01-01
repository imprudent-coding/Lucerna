import type { PublicUser } from "@lucerna/schema";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { BackendError, Result } from "../backend/backend.ts";
import { useBackend } from "../backend/context.tsx";
import { Button } from "../components/buttons.tsx";
import { useErrorText } from "../components/error-text.ts";
import { ErrorPage, Loading } from "../components/states.tsx";
import { detectLanguage, readSavedLanguage } from "../i18n/language.ts";

type SessionState =
  | { status: "loading" }
  | { status: "failed"; error: BackendError }
  /** There is no administrator yet. */
  | { status: "setup"; isConfigured: boolean }
  /** `isLeaving` after a logout, which does not come back to the same page. */
  | { status: "logged_out"; isLeaving: boolean }
  | { status: "logged_in"; user: PublicUser };

interface Session {
  state: Exclude<SessionState, { status: "loading" | "failed" }>;
  /** After a login, or when the current user changed. */
  setUser: (user: PublicUser) => void;
  logOut: () => Promise<Result>;
}

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) throw new Error("There is no SessionProvider");
  return session;
}

/** Inside the pages that need a login. */
export function useUser(): PublicUser {
  const { state } = useSession();
  if (state.status !== "logged_in") throw new Error("There is no user");
  return state.user;
}

/** Knows who is logged in. Not for the players' screen, which has no account. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation();
  const errorText = useErrorText();
  const backend = useBackend();
  const { requests } = backend;
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  const setUser = useCallback(
    (user: PublicUser) => {
      setState({ status: "logged_in", user });
      // Without a choice of the account, that of the browser.
      const language = user.language ?? detectLanguage(readSavedLanguage(), navigator.languages);
      void i18n.changeLanguage(language);
    },
    [i18n],
  );

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      const setup = await requests.getSetupStatus();
      if (!setup.ok) return setup;
      if (setup.value.needed) return setup.value;
      return requests.getCurrentUser();
    };
    void load().then((result) => {
      if (!isCurrent) return;
      if ("configured" in result) setState({ status: "setup", isConfigured: result.configured });
      else if (!result.ok) setState({ status: "failed", error: result.error });
      else if (result.value) setUser(result.value);
      else setState({ status: "logged_out", isLeaving: false });
    });
    return () => {
      isCurrent = false;
    };
  }, [requests, setUser, attempt]);

  useEffect(
    () => backend.onSessionEnd(() => setState({ status: "logged_out", isLeaving: false })),
    [backend],
  );

  const isLeaving = state.status === "logged_out" && state.isLeaving;
  useEffect(() => {
    if (!isLeaving) return;
    // The user is on the login page now, and can open any address from there.
    const forget = () => setState({ status: "logged_out", isLeaving: false });
    window.addEventListener("hashchange", forget, { once: true });
    return () => window.removeEventListener("hashchange", forget);
  }, [isLeaving]);

  const logOut = useCallback(async () => {
    const result = await requests.logOut();
    if (result.ok) setState({ status: "logged_out", isLeaving: true });
    return result;
  }, [requests]);

  const session = useMemo(
    () =>
      state.status === "loading" || state.status === "failed" ? null : { state, setUser, logOut },
    [state, setUser, logOut],
  );

  if (state.status === "failed") {
    return (
      <ErrorPage title={t("page.unavailable.title")} message={errorText(state.error)}>
        <Button
          kind="primary"
          onClick={() => {
            setState({ status: "loading" });
            setAttempt(attempt + 1);
          }}
        >
          {t("common.retry")}
        </Button>
      </ErrorPage>
    );
  }
  if (!session) return <Loading />;
  return <SessionContext value={session}>{children}</SessionContext>;
}
