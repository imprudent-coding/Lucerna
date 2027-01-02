import { useEffect, useRef, useState, type ReactNode, type SubmitEvent } from "react";
import { useTranslation } from "react-i18next";
import type { BackendError, Result } from "../backend/backend.ts";
import { Button } from "./buttons.tsx";
import { useDialogLock } from "./dialogs.tsx";
import { useErrorText } from "./error-text.ts";
import { useBusy } from "./use-busy.ts";

export interface FormState<Field extends string> {
  submit: (event: SubmitEvent) => void;
  isBusy: boolean;
  /** Seconds to wait after too many attempts, or 0. */
  wait: number;
  /** The text of the last error, if it is about this field. */
  errorOf: (field: Field) => string | undefined;
  /** The text of the last error, if it is about no field. */
  error: string | undefined;
}

/** Sends a form one time at once, and keeps its last error. */
export function useForm<Field extends string, Value>({
  send,
  onDone,
  onError,
  fields,
  places = {},
}: {
  send: () => Promise<Result<Value>>;
  onDone: (value: Value) => void;
  onError?: (error: BackendError) => void;
  /** As they are called in the request, which names them in its errors. */
  fields: readonly Field[];
  /** The field that other errors are about. */
  places?: Partial<Record<BackendError["code"], Field>>;
}): FormState<Field> {
  const errorText = useErrorText();
  const { t } = useTranslation();
  const [error, setError] = useState<BackendError | null>(null);
  const [isBusy, run] = useBusy();
  const isMounted = useRef(false);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);
  const [wait, setWait] = useState(0);
  const waitEnd = useRef(0);

  const isWaiting = wait > 0;
  useEffect(() => {
    if (!isWaiting) return;
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((waitEnd.current - Date.now()) / 1000));
      setWait(left);
      if (left === 0) setError(null);
    }, 250);
    return () => clearInterval(timer);
  }, [isWaiting]);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (isWaiting) return;
    run(async () => {
      setError(null);
      const result = await send();
      // The user went to another page, where this answer has nothing to do.
      if (!isMounted.current) return;
      if (result.ok) return onDone(result.value);
      setError(result.error);
      if (result.error.code === "too_many_attempts") {
        const { seconds } = result.error.params;
        waitEnd.current = Date.now() + seconds * 1000;
        setWait(seconds);
      }
      onError?.(result.error);
    });
  };

  const cause = error?.code === "invalid_message" ? error.params.errors[0] : undefined;
  const place = error && (fields.find((field) => field === cause?.path[0]) ?? places[error.code]);
  const text = () => {
    if (!error) return undefined;
    if (error.code === "too_many_attempts") {
      return t("form.tooManyAttempts", { count: error.params.seconds });
    }
    if (cause?.code === "out_of_range" && cause.params.of === "length") {
      const { min, max } = cause.params;
      if (min !== undefined) return t("form.tooShort", { min });
      if (max !== undefined) return t("form.tooLong", { max });
    }
    return errorText(error);
  };

  return {
    submit,
    isBusy,
    wait,
    errorOf: (field) => (place === field ? text() : undefined),
    error: place ? undefined : text(),
  };
}

/** The fields are the children. In a dialog, `onCancel` closes it. */
export function Form<Field extends string>({
  form,
  submitLabel,
  onCancel,
  children,
}: {
  form: FormState<Field>;
  submitLabel: string;
  onCancel?: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const element = useRef<HTMLFormElement>(null);
  const { isBusy, wait, error } = form;
  useDialogLock(isBusy);
  // After an answer, to correct the field at once.
  useEffect(() => {
    if (isBusy) return;
    element.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [isBusy]);
  return (
    <form ref={element} className="form" onSubmit={form.submit}>
      {children}
      {error !== undefined && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className={onCancel ? "dialog-actions" : "actions"}>
        {onCancel && (
          <Button isBlocked={isBusy} onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        )}
        <Button type="submit" kind="primary" isBusy={isBusy} isBlocked={wait > 0}>
          {wait > 0 ? t("form.wait", { seconds: wait }) : submitLabel}
        </Button>
      </div>
    </form>
  );
}
