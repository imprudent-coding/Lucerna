import type { CampaignsResponse } from "@lucerna/schema";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccountMenu } from "../accounts/AccountMenu.tsx";
import type { Result } from "../backend/backend.ts";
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
  const [result, setResult] = useState<Result<CampaignsResponse> | null>(null);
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
      ) : (
        <CampaignList {...result.value} />
      )}
    </Page>
  );
}

function CampaignList({ campaigns, unreadable }: CampaignsResponse) {
  const { t } = useTranslation();
  return (
    <>
      {unreadable.length > 0 && <p>{t("campaigns.unreadable", { count: unreadable.length })}</p>}
      {campaigns.length === 0 && unreadable.length === 0 && (
        <EmptyState title={t("campaigns.empty")} />
      )}
      <ul className="campaigns">
        {campaigns.map(({ id, name }) => (
          <li key={id}>
            <a href={hrefOf({ page: "table", campaignId: id })}>{name}</a>
          </li>
        ))}
      </ul>
    </>
  );
}
