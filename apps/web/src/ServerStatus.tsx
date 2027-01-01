import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

const TIMEOUT_MS = 5_000;

async function isReachable(signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch("/health", { signal });
    const body = (await response.json()) as { status?: unknown } | null;
    return response.ok && body?.status === "ok";
  } catch {
    return false;
  }
}

export function ServerStatus() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<"checking" | "reachable" | "unreachable">("checking");

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let unmounted = false;
    void isReachable(controller.signal).then((reachable) => {
      clearTimeout(timer);
      if (!unmounted) setStatus(reachable ? "reachable" : "unreachable");
    });
    return () => {
      unmounted = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, []);

  return (
    <p role="status" className="server-status" data-status={status}>
      {t(`server.${status}`)}
    </p>
  );
}
