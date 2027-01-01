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
import type { BackendError } from "../backend/backend.ts";
import { IconButton } from "./buttons.tsx";
import { useErrorText } from "./error-text.ts";
import { CloseIcon } from "./icons.tsx";

/** How long an information stays. An error stays until it is closed. */
const INFO_MS = 6_000;
const MAX_SHOWN = 4;

interface Notification {
  id: number;
  kind: "info" | "error";
  text: string;
}

interface Notify {
  /** The text is already translated. */
  info: (text: string) => void;
  error: (error: BackendError) => void;
}

const NotifyContext = createContext<Notify | null>(null);

export function useNotify(): Notify {
  const notify = use(NotifyContext);
  if (!notify) throw new Error("There is no NotificationsProvider");
  return notify;
}

let lastId = 0;

/** Shows short messages in a corner and reads them to screen readers, errors at once. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const [shown, setShown] = useState<readonly Notification[]>([]);

  const add = useCallback((kind: Notification["kind"], text: string) => {
    setShown((current) => [
      // The same message again is announced again, without a copy.
      ...current.filter((other) => other.text !== text).slice(1 - MAX_SHOWN),
      { id: ++lastId, kind, text },
    ]);
  }, []);
  const close = useCallback(
    (id: number) => setShown((current) => current.filter((other) => other.id !== id)),
    [],
  );
  const notify = useMemo(
    () => ({
      info: (text: string) => add("info", text),
      error: (error: BackendError) => add("error", errorText(error)),
    }),
    [add, errorText],
  );

  return (
    <NotifyContext value={notify}>
      {children}
      {/* Both are always there: screen readers only follow regions that they already know. */}
      <div className="notifications">
        {(["info", "error"] as const).map((kind) => (
          <div key={kind} role={kind === "error" ? "alert" : "status"}>
            {shown
              .filter((notification) => notification.kind === kind)
              .map(({ id, text }) => (
                <NotificationView key={id} id={id} kind={kind} onClose={close}>
                  <span>{text}</span>
                  <IconButton
                    label={t("common.close")}
                    icon={<CloseIcon />}
                    tooltipSide="bottom-left"
                    onClick={() => close(id)}
                  />
                </NotificationView>
              ))}
          </div>
        ))}
      </div>
    </NotifyContext>
  );
}

function NotificationView({
  id,
  kind,
  onClose,
  children,
}: Pick<Notification, "id" | "kind"> & { onClose: (id: number) => void; children: ReactNode }) {
  useEffect(() => {
    if (kind === "error") return;
    const timer = setTimeout(() => onClose(id), INFO_MS);
    return () => clearTimeout(timer);
  }, [id, kind, onClose]);
  return <div className={`notification notification-${kind}`}>{children}</div>;
}
