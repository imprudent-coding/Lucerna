import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Result } from "../../backend/backend.ts";
import { useBackend } from "../../backend/context.tsx";
import { Button } from "../../components/buttons.tsx";
import { ConfirmDialog } from "../../components/dialogs.tsx";
import { TextField } from "../../components/fields.tsx";
import { useNotify } from "../../components/notifications.tsx";
import { Loaded } from "../../components/states.tsx";
import { useBusy } from "../../components/use-busy.ts";
import { useLoaded } from "../../components/use-loaded.ts";
import { hrefOf } from "../../routes.ts";
import { useGm } from "../gm-context.ts";

/** The link of the players' screen: making it, opening it and taking it back. */
export function PlayersLink() {
  const { t } = useTranslation();
  const { state } = useGm();
  const { requests } = useBackend();
  const { id } = state.campaign;
  const load = useCallback(() => requests.getPlayersLink(id), [requests, id]);
  const { result, reload } = useLoaded(load);
  /** What was done here after that answer. */
  const [done, setDone] = useState<{ key: string | null; after: typeof result } | null>(null);
  const changed = done?.after === result ? done : null;
  useEffect(() => {
    // Another window can have changed it, and nothing tells this one.
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // The button that had the focus is gone.
    if (done && document.activeElement === document.body) heading.current?.focus();
  }, [done]);
  return (
    <section
      onFocus={({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget)) reload();
      }}
    >
      <h2 ref={heading} tabIndex={-1}>
        {t("gm.players.link")}
      </h2>
      <Loaded result={result} onRetry={reload}>
        {(loaded) => {
          const key = changed ? changed.key : loaded;
          const change = (next: string | null) => {
            setDone({ key: next, after: result });
            // It also drops an answer that left before the change.
            reload();
          };
          return key === null ? (
            <NoLink campaignId={id} onChange={change} />
          ) : (
            <Link campaignId={id} accessKey={key} onChange={change} />
          );
        }}
      </Loaded>
    </section>
  );
}

interface LinkProps {
  campaignId: string;
  onChange: (key: string | null) => void;
}

function NoLink({ campaignId, onChange }: LinkProps) {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const notify = useNotify();
  const [isBusy, run] = useBusy();
  const create = () =>
    run(async () => {
      // Another window can have made one, and a new one would close the screens that use it.
      const current = await requests.getPlayersLink(campaignId);
      const link =
        current.ok && current.value === null
          ? await requests.createPlayersLink(campaignId)
          : current;
      if (!link.ok) notify.error(link.error);
      else if (link.value !== null) onChange(link.value);
    });
  return (
    <>
      <p className="gm-panel-help">{t("gm.players.noLink")}</p>
      <Button kind="primary" isBusy={isBusy} onClick={create}>
        {t("gm.players.createLink")}
      </Button>
    </>
  );
}

function Link({ campaignId, accessKey, onChange }: LinkProps & { accessKey: string }) {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const notify = useNotify();
  const [asked, setAsked] = useState<"replace" | "revoke" | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const href = new URL(hrefOf({ page: "players", key: accessKey }), window.location.href).href;

  const copy = async () => {
    const isCopied = await copyFrom(field.current, href);
    notify.info(t(isCopied ? "gm.players.copied" : "gm.players.notCopied"), "link");
  };
  const change = async (answer: Result<string | void>): Promise<Result<unknown>> => {
    if (answer.ok) onChange(answer.value ?? null);
    return Promise.resolve(answer);
  };
  return (
    <div className="players-link">
      <p className="gm-panel-help">{t("gm.players.linkHelp")}</p>
      <div className="actions">
        <a
          className="button button-primary"
          href={href}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            // A window, and not a tab, so that it can go on the television.
            window.open(href, "_blank", "popup,noreferrer,width=1280,height=720");
          }}
        >
          {t("gm.players.open")}
        </a>
        <Button onClick={() => void copy()}>{t("gm.players.copy")}</Button>
      </div>
      <TextField
        ref={field}
        label={t("gm.players.address")}
        value={href}
        onChange={() => {}}
        readOnly
        onFocus={({ target }) => target.select()}
      />
      <div className="actions">
        <Button onClick={() => setAsked("replace")}>{t("gm.players.replace")}</Button>
        <Button kind="danger" onClick={() => setAsked("revoke")}>
          {t("gm.players.revoke")}
        </Button>
      </div>
      {asked === "replace" && (
        <ConfirmDialog
          title={t("gm.players.confirmReplace")}
          confirmLabel={t("gm.players.replaceSubmit")}
          onClose={() => setAsked(null)}
          onConfirm={async () => change(await requests.createPlayersLink(campaignId))}
        >
          <p>{t("gm.players.replaceHelp")}</p>
        </ConfirmDialog>
      )}
      {asked === "revoke" && (
        <ConfirmDialog
          title={t("gm.players.confirmRevoke")}
          confirmLabel={t("gm.players.revokeSubmit")}
          onClose={() => setAsked(null)}
          onConfirm={async () => change(await requests.revokePlayersLink(campaignId))}
        >
          <p>{t("gm.players.revokeHelp")}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Returns false if the user has to do it: then the text is selected. */
async function copyFrom(field: HTMLInputElement | null, text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Without HTTPS, as in a home network, there is only the old way.
    field?.focus();
    field?.select();
    return document.execCommand("copy");
  }
}
