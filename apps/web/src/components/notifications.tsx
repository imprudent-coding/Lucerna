import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { BackendError } from "../backend/backend.ts";
import { Button, IconButton } from "./buttons.tsx";
import { useErrorText } from "./error-text.ts";
import { CloseIcon } from "./icons.tsx";

/** How long an information stays. An error stays until it is closed. */
const INFO_MS = 6_000;
/** Longer with a button, to have the time to reach it. */
const ACTION_MS = 20_000;
const MAX_SHOWN = 4;

export interface NotificationAction {
  /** Already translated. */
  label: string;
  run: () => void;
}

interface Notification {
  id: number;
  kind: "info" | "error";
  text: string;
  topic?: string | undefined;
  action?: NotificationAction | undefined;
}

interface Notify {
  /**
   * The text is already translated. It takes the place of the last one on the same topic. The action
   * is a button that also closes the message.
   */
  info: (text: string, topic?: string, action?: NotificationAction) => void;
  /** A text is already translated. */
  error: (error: BackendError | string) => void;
  /** Takes away the one on a topic, when it is no longer true. */
  withdraw: (topic: string) => void;
  /** Takes away all of them. */
  clear: () => void;
}

const NotifyContext = createContext<Notify | null>(null);

export function useNotify(): Notify {
  const notify = use(NotifyContext);
  if (!notify) throw new Error("There is no NotificationsProvider");
  return notify;
}

type Hosts = readonly HTMLElement[];
const HostsContext = createContext<((change: (hosts: Hosts) => Hosts) => void) | null>(null);

/**
 * Takes the notifications inside an open dialog, which makes the rest of the page inert: even in the
 * top layer, from outside they could be seen but neither clicked nor read by a screen reader.
 */
export function NotificationsHost() {
  const changeHosts = use(HostsContext);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!host || !changeHosts) return;
    changeHosts((hosts) => [...hosts, host]);
    return () => changeHosts((hosts) => hosts.filter((other) => other !== host));
  }, [host, changeHosts]);
  return <div ref={setHost} />;
}

let lastId = 0;

/** Shows short messages in a corner and reads them to screen readers, errors at once. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const [hosts, setHosts] = useState<Hosts>([]);
  const [shown, setShown] = useState<readonly Notification[]>([]);

  const add = useCallback(
    (kind: Notification["kind"], text: string, topic?: string, action?: NotificationAction) => {
      setShown((current) => [
        // The same message again is announced again, without a copy.
        ...current
          .filter((other) => other.text !== text && (!topic || other.topic !== topic))
          .slice(1 - MAX_SHOWN),
        { id: ++lastId, kind, text, topic, action },
      ]);
    },
    [],
  );
  const close = useCallback(
    (id: number) => setShown((current) => current.filter((other) => other.id !== id)),
    [],
  );
  const notify = useMemo(
    () => ({
      info: (text: string, topic?: string, action?: NotificationAction) =>
        add("info", text, topic, action),
      error: (error: BackendError | string) =>
        add("error", typeof error === "string" ? error : errorText(error)),
      withdraw: (topic: string) =>
        setShown((current) => current.filter((other) => other.topic !== topic)),
      clear: () => setShown([]),
    }),
    [add, errorText],
  );

  // Both are always there: screen readers only follow regions that they already know.
  const regions = (
    <div className="notifications">
      {(["info", "error"] as const).map((kind) => (
        <div key={kind} role={kind === "error" ? "alert" : "status"}>
          {shown
            .filter((notification) => notification.kind === kind)
            .map(({ id, text, action }) => (
              <NotificationView
                key={id}
                id={id}
                duration={kind === "error" ? null : action ? ACTION_MS : INFO_MS}
                kind={kind}
                onClose={close}
              >
                <span>{text}</span>
                {action && (
                  <Button
                    onClick={() => {
                      close(id);
                      action.run();
                    }}
                  >
                    {action.label}
                  </Button>
                )}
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
  );
  const host = hosts.at(-1);

  return (
    <HostsContext value={setHosts}>
      <NotifyContext value={notify}>
        {children}
        {host ? createPortal(regions, host) : regions}
      </NotifyContext>
    </HostsContext>
  );
}

function NotificationView({
  id,
  kind,
  duration,
  onClose,
  children,
}: Pick<Notification, "id" | "kind"> & {
  /** Null until it is closed. */
  duration: number | null;
  onClose: (id: number) => void;
  children: ReactNode;
}) {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // In a dialog that scrolls it is after all the rest. jsdom does not have the function.
    if (kind === "error" && element.current?.closest("dialog"))
      element.current.scrollIntoView?.({ block: "nearest" });
  }, [kind]);
  useEffect(() => {
    if (duration === null) return;
    const timer = setTimeout(() => onClose(id), duration);
    return () => clearTimeout(timer);
  }, [id, duration, onClose]);
  return (
    <div ref={element} className={`notification notification-${kind}`}>
      {children}
    </div>
  );
}
