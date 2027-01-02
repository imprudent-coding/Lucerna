import type {
  ChangeCampaignRequest,
  CampaignsResponse,
  CampaignSummary,
  DistanceUnit,
  Language,
} from "@lucerna/schema";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { UserPage } from "../accounts/UserPage.tsx";
import { useBackend } from "../backend/context.tsx";
import { Button } from "../components/buttons.tsx";
import { ConfirmDialog, Dialog } from "../components/dialogs.tsx";
import { Select, TextField } from "../components/fields.tsx";
import { Form, useForm } from "../components/form.tsx";
import { MenuButton } from "../components/menu.tsx";
import { useNotify } from "../components/notifications.tsx";
import { EmptyState, Loaded } from "../components/states.tsx";
import { useLoaded } from "../components/use-loaded.ts";
import { defaultDistanceUnit, formatDistance } from "../i18n/format.ts";
import { hrefOf, navigate } from "../routes.ts";

/** What is open over the list. */
type Open =
  { action: "create" } | { action: "change" | "delete"; campaign: CampaignSummary } | null;

export function CampaignsPage() {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const { result, reload } = useLoaded(useCallback(() => requests.listCampaigns(), [requests]));
  const notify = useNotify();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const done = (text: string) => {
    notify.info(text);
    reload();
  };

  return (
    <UserPage title={t("campaigns.title")} current="campaigns">
      <Loaded result={result} onRetry={reload}>
        {(list) => (
          <CampaignList {...list} onOpen={setOpen} onCreate={() => setOpen({ action: "create" })} />
        )}
      </Loaded>
      {open?.action === "create" && (
        <CreateDialog
          onClose={close}
          onDone={({ id }) => navigate({ page: "table", campaignId: id })}
        />
      )}
      {open?.action === "change" && (
        <ChangeDialog
          campaign={open.campaign}
          onClose={close}
          onDone={() => {
            close();
            done(t("campaigns.changed"));
          }}
        />
      )}
      {open?.action === "delete" && (
        <ConfirmDialog
          title={t("campaigns.confirmDelete", { name: open.campaign.name })}
          confirmLabel={t("campaigns.deleteSubmit")}
          onClose={close}
          onConfirm={async () => {
            const answer = await requests.deleteCampaign(open.campaign.id);
            if (answer.ok) done(t("campaigns.deleted", { name: open.campaign.name }));
            return answer;
          }}
        >
          <p>{t("campaigns.deleteHelp")}</p>
          <p>
            <strong>{t("campaigns.deleteWarning")}</strong>
          </p>
        </ConfirmDialog>
      )}
    </UserPage>
  );
}

function CampaignList({
  campaigns,
  unreadable,
  onOpen,
  onCreate,
}: CampaignsResponse & { onOpen: (open: Open) => void; onCreate: () => void }) {
  const { t, i18n } = useTranslation();
  const create = (
    <Button kind="primary" onClick={onCreate}>
      {t("campaigns.create")}
    </Button>
  );
  if (campaigns.length === 0 && unreadable.length === 0) {
    return (
      <EmptyState title={t("campaigns.empty")}>
        <p>{t("campaigns.emptyHelp")}</p>
        {create}
      </EmptyState>
    );
  }
  return (
    <>
      <div className="actions">{create}</div>
      {unreadable.length > 0 && (
        <p className="notice">{t("campaigns.unreadable", { count: unreadable.length })}</p>
      )}
      <ul className="campaigns">
        {campaigns.map((campaign) => (
          <li key={campaign.id}>
            <a href={hrefOf({ page: "table", campaignId: campaign.id })}>{campaign.name}</a>
            <span className="campaigns-unit">
              {t("campaigns.perSquare", {
                distance: formatDistance(1, i18n.language as Language, campaign.distanceUnit),
              })}
            </span>
            <MenuButton
              label={t("common.actionsFor", { name: campaign.name })}
              items={[
                {
                  label: t("campaigns.change"),
                  onSelect: () => onOpen({ action: "change", campaign }),
                },
                {
                  label: t("campaigns.delete"),
                  isDangerous: true,
                  onSelect: () => onOpen({ action: "delete", campaign }),
                },
              ]}
            >
              {t("common.actions")}
            </MenuButton>
          </li>
        ))}
      </ul>
    </>
  );
}

function CampaignFields({
  name,
  onName,
  nameError,
  unit,
  onUnit,
  unitError,
}: {
  name: string;
  onName: (name: string) => void;
  nameError: string | undefined;
  unit: DistanceUnit;
  onUnit: (unit: DistanceUnit) => void;
  unitError: string | undefined;
}) {
  const { t, i18n } = useTranslation();
  const units: DistanceUnit[] = ["metres", "feet"];
  return (
    <>
      <TextField
        label={t("account.name")}
        value={name}
        onChange={onName}
        autoComplete="off"
        required
        error={nameError}
      />
      <Select
        label={t("campaigns.unit")}
        hint={t("campaigns.unitHint")}
        value={unit}
        options={units.map((value) => ({
          value,
          label: t(`campaigns.units.${value}`, {
            distance: formatDistance(1, i18n.language as Language, value),
          }),
        }))}
        onChange={onUnit}
        error={unitError}
      />
    </>
  );
}

interface FormDialogProps {
  onClose: () => void;
  onDone: (campaign: CampaignSummary) => void;
}

function CreateDialog({ onClose, onDone }: FormDialogProps) {
  const { t, i18n } = useTranslation();
  const { requests } = useBackend();
  const [name, setName] = useState("");
  const [unit, setUnit] = useState(() => defaultDistanceUnit(i18n.language as Language));
  const form = useForm({
    send: () => requests.createCampaign({ name, distanceUnit: unit }),
    onDone,
    fields: ["name", "distanceUnit"],
  });
  return (
    <Dialog title={t("campaigns.create")} onClose={onClose}>
      <Form form={form} submitLabel={t("campaigns.createSubmit")} onCancel={onClose}>
        <CampaignFields
          name={name}
          onName={setName}
          nameError={form.errorOf("name")}
          unit={unit}
          onUnit={setUnit}
          unitError={form.errorOf("distanceUnit")}
        />
      </Form>
    </Dialog>
  );
}

function ChangeDialog({
  campaign,
  onClose,
  onDone,
}: FormDialogProps & { campaign: CampaignSummary }) {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const [name, setName] = useState(campaign.name);
  const [unit, setUnit] = useState(campaign.distanceUnit);
  const form = useForm({
    send: () => {
      // Only what was changed, so that another window does not lose its own changes.
      const changes: ChangeCampaignRequest = {
        ...(name !== campaign.name && { name }),
        ...(unit !== campaign.distanceUnit && { distanceUnit: unit }),
      };
      if (Object.keys(changes).length === 0) {
        return Promise.resolve({ ok: true as const, value: campaign });
      }
      return requests.changeCampaign(campaign.id, changes);
    },
    onDone,
    fields: ["name", "distanceUnit"],
  });
  return (
    <Dialog title={t("campaigns.changeTitle", { name: campaign.name })} onClose={onClose}>
      <Form form={form} submitLabel={t("common.save")} onCancel={onClose}>
        <CampaignFields
          name={name}
          onName={setName}
          nameError={form.errorOf("name")}
          unit={unit}
          onUnit={setUnit}
          unitError={form.errorOf("distanceUnit")}
        />
      </Form>
    </Dialog>
  );
}
