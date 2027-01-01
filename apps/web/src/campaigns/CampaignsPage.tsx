import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccountMenu } from "../accounts/AccountMenu.tsx";
import type { CampaignSummary, Result } from "../backend/backend.ts";
import { useBackend } from "../backend/context.tsx";
import { Button } from "../components/buttons.tsx";
import { useErrorText } from "../components/error-text.ts";
import { Page } from "../components/page.tsx";
import { EmptyState, Loading } from "../components/states.tsx";
import { hrefOf } from "../routes.ts";

export function CampaignsPage() {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const errorText = useErrorText();
  const [result, setResult] = useState<Result<CampaignSummary[]> | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isCurrent = true;
    void requests.listCampaigns().then((answer) => {
      if (isCurrent) setResult(answer);
    });
    return () => {
      isCurrent = false;
    };
  }, [requests, attempt]);

  return (
    <Page title={t("campaigns.title")} controls={<AccountMenu />}>
      {!result ? (
        <Loading />
      ) : !result.ok ? (
        <div className="actions">
          <p role="alert">{errorText(result.error)}</p>
          <Button onClick={() => setAttempt(attempt + 1)}>{t("common.retry")}</Button>
        </div>
      ) : result.value.length === 0 ? (
        <EmptyState title={t("campaigns.empty")} />
      ) : (
        <ul className="campaigns">
          {result.value.map(({ id, name }) => (
            <li key={id}>
              <a href={hrefOf({ page: "table", campaignId: id })}>{name}</a>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
