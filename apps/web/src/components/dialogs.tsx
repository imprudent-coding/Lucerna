import {
  createContext,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { BackendError, Result } from "../backend/backend.ts";
import { Button, IconButton } from "./buttons.tsx";
import { useErrorText } from "./error-text.ts";
import { CloseIcon } from "./icons.tsx";
import { NotificationsHost } from "./notifications.tsx";
import { useBusy } from "./use-busy.ts";

interface DialogProps {
  title: string;
  /** Asked with Escape or the close button. The caller then stops rendering the dialog. */
  onClose: () => void;
  children: ReactNode;
}

const LockContext = createContext<((isLocked: boolean) => void) | null>(null);

/**
 * Keeps the dialog around this component open while a request is running: its answer must find the
 * dialog that asked, and not another one.
 */
export function useDialogLock(isLocked: boolean): void {
  const lock = use(LockContext);
  useEffect(() => {
    if (!isLocked || !lock) return;
    lock(true);
    return () => lock(false);
  }, [isLocked, lock]);
}

/** Open as long as it is rendered. The browser keeps the focus inside, and gives it back at the end. */
export function Dialog({
  title,
  onClose,
  children,
  isAlert = false,
}: DialogProps & { isAlert?: boolean }) {
  const { t } = useTranslation();
  const titleId = useId();
  const element = useRef<HTMLDialogElement>(null);

  const [isLocked, setIsLocked] = useState(false);

  // Not an effect: to give the focus back, it must close before its element is removed.
  useLayoutEffect(() => {
    const dialog = element.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={element}
      className="dialog"
      role={isAlert ? "alertdialog" : undefined}
      aria-labelledby={titleId}
      onCancel={(event) => {
        if (event.target !== element.current) return;
        event.preventDefault();
        if (!isLocked) onClose();
      }}
      // A browser can close it in spite of the above, if Escape is pressed twice.
      onClose={() => {
        if (!element.current || element.current.open) return;
        if (isLocked) element.current.showModal();
        else onClose();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      <LockContext value={setIsLocked}>{children}</LockContext>
      {/* The last, so that the focus starts from the content. */}
      {!isAlert && (
        <IconButton
          className="dialog-close"
          label={t("common.close")}
          icon={<CloseIcon />}
          tooltipSide="bottom-left"
          aria-disabled={isLocked || undefined}
          onClick={() => {
            if (!isLocked) onClose();
          }}
        />
      )}
      <NotificationsHost />
    </dialog>
  );
}

/** Asks before something that cannot be undone. The focus starts from "Cancel". */
export function ConfirmDialog({
  title,
  children,
  onClose,
  ...question
}: DialogProps & {
  confirmLabel: string;
  /** The dialog waits for the result. It closes, or shows the error and can be confirmed again. */
  onConfirm: () => Promise<Result<unknown>>;
}) {
  return (
    <Dialog title={title} onClose={onClose} isAlert>
      {children}
      <Question {...question} onClose={onClose} />
    </Dialog>
  );
}

function Question({
  confirmLabel,
  onConfirm,
  onClose,
}: {
  confirmLabel: string;
  onConfirm: () => Promise<Result<unknown>>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const [isBusy, run] = useBusy();
  const [error, setError] = useState<BackendError | null>(null);
  useDialogLock(isBusy);
  const confirm = () =>
    run(async () => {
      setError(null);
      const result = await onConfirm();
      if (result.ok) onClose();
      else setError(result.error);
    });
  return (
    <>
      {error && (
        <p className="field-error" role="alert">
          {errorText(error)}
        </p>
      )}
      <div className="dialog-actions">
        <Button isBlocked={isBusy} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button kind="danger" isBusy={isBusy} onClick={confirm}>
          {confirmLabel}
        </Button>
      </div>
    </>
  );
}
