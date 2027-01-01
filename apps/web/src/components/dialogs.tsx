import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, IconButton } from "./buttons.tsx";
import { CloseIcon } from "./icons.tsx";

interface DialogProps {
  title: string;
  /** Asked with Escape or the close button. The caller then stops rendering the dialog. */
  onClose: () => void;
  children: ReactNode;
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
        onClose();
      }}
      // A browser can close it in spite of the above, if Escape is pressed twice.
      onClose={() => {
        if (element.current && !element.current.open) onClose();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {children}
      {/* The last, so that the focus starts from the content. */}
      {!isAlert && (
        <IconButton
          className="dialog-close"
          label={t("common.close")}
          icon={<CloseIcon />}
          tooltipSide="bottom-left"
          onClick={onClose}
        />
      )}
    </dialog>
  );
}

/** Asks before something that cannot be undone. The focus starts from "Cancel". */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  onConfirm,
  onClose,
}: DialogProps & {
  confirmLabel: string;
  /** The dialog waits for its end, then closes. */
  onConfirm: () => void | Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [isBusy, setIsBusy] = useState(false);
  const confirm = async () => {
    setIsBusy(true);
    try {
      await onConfirm();
    } finally {
      onClose();
    }
  };
  return (
    <Dialog title={title} onClose={onClose} isAlert>
      {children}
      <div className="dialog-actions">
        <Button onClick={onClose}>{t("common.cancel")}</Button>
        <Button kind="danger" isBusy={isBusy} onClick={() => void confirm()}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
