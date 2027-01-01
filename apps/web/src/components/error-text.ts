import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { BackendError } from "../backend/backend.ts";
import { describeError } from "../i18n/describe-error.ts";

export function useErrorText(): (error: BackendError) => string {
  const { i18n } = useTranslation();
  return useCallback(
    (error) => {
      // What is wrong in the message says more than that it is wrong.
      const cause = error.code === "invalid_message" ? error.params.errors[0] : undefined;
      return describeError(i18n, cause ?? error);
    },
    [i18n],
  );
}
