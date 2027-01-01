import type { PublicUser, SetupStatus } from "@lucerna/schema";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { BackendError, Result } from "../backend/backend.ts";
import { useBackend } from "../backend/context.tsx";
import { Button } from "../components/buttons.tsx";
import { useErrorText } from "../components/error-text.ts";
import { useNotify } from "../components/notifications.tsx";
import { ErrorPage, Loading } from "../components/states.tsx";
import { detectLanguage, readSavedLanguage } from "../i18n/language.ts";

type SessionState =
  | { status: "loading" }
  | { status: "failed"; error: BackendError }
  /** There is no administrator yet. */
  | { status: "setup"; isConfigured: boolean }
  /**
   * `left` after a logout, which does not come back to the same page, and `ended` if the login ended
   * by itself.
   */
  | { status: "logged_out"; reason: "none" | "left" | "ended" }
  /** `isLeaving` during a logout. */
  | { status: "logged_in"; user: PublicUser; isLeaving?: boolean };

interface Session {
  state: Exclude<SessionState, { status: "loading" | "failed" }>;
  /** After a login. */
  setUser: (user: PublicUser) => void;
  /** The same user, with something changed. */
  updateUser: (user: PublicUser) => void;
  logOut: (where?: "here" | "everywhere") => Promise<Result>;
  /** Asks the server again. */
  reload: () => void;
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

  const notify = useNotify();
  /** Another window changed the user, and nobody has been told yet. */
  const isReplaced = useRef(false);

  const setUser = useCallback((user: PublicUser) => setState({ status: "logged_in", user }), []);
  const updateUser = useCallback(
    (user: PublicUser) =>
      setState((current) =>
        // A late answer must not bring back who is no longer logged in.
        current.status === "logged_in" && current.user.id === user.id
          ? { ...current, user }
          : current,
      ),
    [],
  );

  const user = state.status === "logged_in" ? state.user : null;
  useEffect(() => {
    if (!user) return;
    // Without a choice of the account, that of the browser.
    const language = user.language ?? detectLanguage(readSavedLanguage(), navigator.languages);
    void i18n.changeLanguage(language);
  }, [i18n, user]);

  const isLoggedOut = state.status === "logged_out";
  useEffect(() => {
    // They are for who was there before.
    if (isLoggedOut) notify.clear();
  }, [isLoggedOut, notify]);

  // An event, as `i18n` and `notify` change with the language, which is no reason to ask again.
  const showLoaded = useEffectEvent((result: Result<PublicUser | null> | SetupStatus) => {
    if ("configured" in result) setState({ status: "setup", isConfigured: result.configured });
    else if (!result.ok) setState({ status: "failed", error: result.error });
    else if (result.value) {
      setUser(result.value);
      if (isReplaced.current) notify.info(i18n.t("account.replaced", { name: result.value.name }));
    } else setState({ status: "logged_out", reason: "none" });
    isReplaced.current = false;
  });

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      const setup = await requests.getSetupStatus();
      if (!setup.ok) return setup;
      if (setup.value.needed) return setup.value;
      return requests.getCurrentUser();
    };
    void load().then((result) => {
      if (isCurrent) showLoaded(result);
    });
    return () => {
      isCurrent = false;
    };
  }, [requests, attempt]);

  const reload = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((attempt) => attempt + 1);
  }, []);

  useEffect(
    () =>
      backend.onSessionEnd((reason) => {
        if (reason === "replaced") {
          isReplaced.current = true;
          notify.clear();
          return reload();
        }
        setState((current) =>
          // A logout also closes the tables, which then say that the login ended.
          current.status === "logged_in" && !current.isLeaving
            ? { status: "logged_out", reason: "ended" }
            : current,
        );
      }),
    [backend, notify, reload],
  );

  const isLeaving = state.status === "logged_out" && state.reason === "left";
  useEffect(() => {
    if (!isLeaving) return;
    // The user is on the login page now, and can open any address from there.
    const forget = () => setState({ status: "logged_out", reason: "none" });
    window.addEventListener("hashchange", forget, { once: true });
    return () => window.removeEventListener("hashchange", forget);
  }, [isLeaving]);

  const logOut = useCallback(
    async (where: "here" | "everywhere" = "here"): Promise<Result> => {
      const setIsLeaving = (isLeaving: boolean) =>
        setState((current) =>
          current.status === "logged_in" ? { ...current, isLeaving } : current,
        );
      setIsLeaving(true);
      const result = await (where === "here" ? requests.logOut() : requests.logOutEverywhere());
      // Without a login there is nothing left to do.
      if (!result.ok && result.error.code !== "not_signed_in") {
        setIsLeaving(false);
        return result;
      }
      setState((current) =>
        current.status === "logged_in" ? { status: "logged_out", reason: "left" } : current,
      );
      return { ok: true, value: undefined };
    },
    [requests],
  );

  const session = useMemo(
    () =>
      state.status === "loading" || state.status === "failed"
        ? null
        : { state, setUser, updateUser, logOut, reload },
    [state, setUser, updateUser, logOut, reload],
  );

  if (state.status === "failed") {
    return (
      <ErrorPage title={t("page.unavailable.title")} message={errorText(state.error)}>
        <Button kind="primary" onClick={reload}>
          {t("common.retry")}
        </Button>
      </ErrorPage>
    );
  }
  if (!session) return <Loading />;
  return <SessionContext value={session}>{children}</SessionContext>;
}
