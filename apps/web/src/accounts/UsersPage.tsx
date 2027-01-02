import type { PublicUser, Role, UsersResponse } from "@lucerna/schema";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBackend } from "../backend/context.tsx";
import { Button } from "../components/buttons.tsx";
import { ConfirmDialog, Dialog } from "../components/dialogs.tsx";
import { NewPasswordField, Select, TextField } from "../components/fields.tsx";
import { Form, useForm } from "../components/form.tsx";
import { MenuButton } from "../components/menu.tsx";
import { useNotify } from "../components/notifications.tsx";
import { Loaded } from "../components/states.tsx";
import { useBusy } from "../components/use-busy.ts";
import { useLoaded } from "../components/use-loaded.ts";
import { useUser } from "./session.tsx";
import { UserPage } from "./UserPage.tsx";

/** What is open over the list. */
type Open =
  { action: "create" } | { action: "role" | "password" | "disable"; user: PublicUser } | null;

/** The accounts, for the administrators. */
export function UsersPage() {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const { result, reload } = useLoaded(useCallback(() => requests.listUsers(), [requests]));
  const notify = useNotify();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const [isEnabling, run] = useBusy();
  const done = (text: string) => {
    notify.info(text);
    // If the change was to one's own account, this also finds that the login has ended.
    reload();
  };

  const enable = async (user: PublicUser) => {
    const answer = await requests.changeUser(user.id, { disabled: false });
    if (answer.ok) done(t("users.enabled", { name: user.name }));
    else notify.error(answer.error);
  };

  return (
    <UserPage title={t("users.title")} current="users">
      <Loaded result={result} onRetry={reload}>
        {(list) => (
          <>
            <p>{t("users.intro")}</p>
            <div className="actions">
              <Button kind="primary" onClick={() => setOpen({ action: "create" })}>
                {t("users.create")}
              </Button>
            </div>
            <UserTable
              {...list}
              onOpen={setOpen}
              isEnabling={isEnabling}
              onEnable={(user) => run(() => enable(user))}
            />
          </>
        )}
      </Loaded>
      {open?.action === "create" && (
        <CreateDialog
          onClose={close}
          onDone={({ name }) => {
            close();
            done(t("users.created", { name }));
          }}
        />
      )}
      {open?.action === "role" && (
        <RoleDialog
          user={open.user}
          onClose={close}
          onDone={({ name }) => {
            close();
            done(t("users.roleChanged", { name }));
          }}
        />
      )}
      {open?.action === "password" && (
        <PasswordDialog
          user={open.user}
          onClose={close}
          onDone={() => {
            close();
            done(t("users.passwordSet", { name: open.user.name }));
          }}
        />
      )}
      {open?.action === "disable" && (
        <ConfirmDialog
          title={t("users.confirmDisable", { name: open.user.name })}
          confirmLabel={t("users.disable")}
          onClose={close}
          onConfirm={async () => {
            const answer = await requests.changeUser(open.user.id, { disabled: true });
            if (answer.ok) done(t("users.disabled", { name: open.user.name }));
            return answer;
          }}
        >
          <p>{t("users.disableHelp")}</p>
          <OwnAccountWarning user={open.user} />
        </ConfirmDialog>
      )}
    </UserPage>
  );
}

function UserTable({
  users,
  unreadable,
  onOpen,
  isEnabling,
  onEnable,
}: UsersResponse & {
  onOpen: (open: Open) => void;
  isEnabling: boolean;
  onEnable: (user: PublicUser) => void;
}) {
  const { t } = useTranslation();
  const self = useUser();
  return (
    <table className="list">
      <thead>
        <tr>
          <th scope="col">{t("account.name")}</th>
          <th scope="col">{t("users.role")}</th>
          <th scope="col">{t("users.state")}</th>
          <th scope="col">
            <span className="visually-hidden">{t("common.actions")}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {users.map((user) => (
          <tr key={user.id} className={user.disabled ? "list-muted" : undefined}>
            <th scope="row">
              {user.id === self.id ? t("users.self", { name: user.name }) : user.name}
            </th>
            <td>{t(`users.roles.${user.role}`)}</td>
            <td>{user.disabled ? t("users.isDisabled") : t("users.isActive")}</td>
            <td>
              <MenuButton
                label={t("common.actionsFor", { name: user.name })}
                items={[
                  {
                    label: t("users.changeRole"),
                    onSelect: () => onOpen({ action: "role", user }),
                  },
                  {
                    label: t("users.setPassword"),
                    onSelect: () => onOpen({ action: "password", user }),
                  },
                  user.disabled
                    ? {
                        label: t("users.enable"),
                        isDisabled: isEnabling,
                        onSelect: () => onEnable(user),
                      }
                    : {
                        label: t("users.disable"),
                        isDangerous: true,
                        onSelect: () => onOpen({ action: "disable", user }),
                      },
                ]}
              >
                {t("common.actions")}
              </MenuButton>
            </td>
          </tr>
        ))}
        {unreadable.map((id) => (
          <tr key={id} className="list-muted">
            {/* Its name cannot be read either. The log of the server has the id. */}
            <th scope="row" colSpan={4}>
              {t("users.unreadable")}
            </th>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface FormDialogProps {
  user: PublicUser;
  onClose: () => void;
}

function RoleSelect({
  value,
  onChange,
  error,
  current,
}: {
  value: Role;
  onChange: (role: Role) => void;
  error: string | undefined;
  current?: Role;
}) {
  const { t } = useTranslation();
  // There is nothing for the players to do with an account yet.
  const roles: Role[] = ["gm", "administrator", ...(current === "player" ? [current] : [])];
  return (
    <Select
      label={t("users.role")}
      hint={t(`users.roleHints.${value}`)}
      value={value}
      options={roles.map((role) => ({ value: role, label: t(`users.roles.${role}`) }))}
      onChange={onChange}
      error={error}
    />
  );
}

function CreateDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (user: PublicUser) => void;
}) {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("gm");
  const form = useForm({
    send: () => requests.createUser({ name, password, role }),
    onDone,
    fields: ["name", "password", "role"],
    places: { name_taken: "name" },
  });
  return (
    <Dialog title={t("users.create")} onClose={onClose}>
      <Form form={form} submitLabel={t("users.createSubmit")} onCancel={onClose}>
        <TextField
          label={t("account.name")}
          value={name}
          onChange={setName}
          autoComplete="off"
          required
          error={form.errorOf("name")}
        />
        <NewPasswordField
          label={t("account.password")}
          value={password}
          onChange={setPassword}
          error={form.errorOf("password")}
        />
        <p className="field-hint">{t("users.tellPassword")}</p>
        <RoleSelect value={role} onChange={setRole} error={form.errorOf("role")} />
      </Form>
    </Dialog>
  );
}

function RoleDialog({
  user,
  onClose,
  onDone,
}: FormDialogProps & { onDone: (user: PublicUser) => void }) {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const [role, setRole] = useState(user.role);
  const form = useForm({
    send: () => requests.changeUser(user.id, { role }),
    onDone,
    fields: ["role"],
    places: { last_administrator: "role" },
  });
  return (
    <Dialog title={t("users.roleOf", { name: user.name })} onClose={onClose}>
      <Form form={form} submitLabel={t("users.changeRoleSubmit")} onCancel={onClose}>
        <RoleSelect
          value={role}
          onChange={setRole}
          error={form.errorOf("role")}
          current={user.role}
        />
        <p>{t("users.roleHelp")}</p>
        <OwnAccountWarning user={user} />
      </Form>
    </Dialog>
  );
}

function PasswordDialog({ user, onClose, onDone }: FormDialogProps & { onDone: () => void }) {
  const { t } = useTranslation();
  const { requests } = useBackend();
  const [password, setPassword] = useState("");
  const form = useForm({
    send: () => requests.setPassword(user.id, { password }),
    onDone,
    fields: ["password"],
  });
  return (
    <Dialog title={t("users.passwordOf", { name: user.name })} onClose={onClose}>
      <Form form={form} submitLabel={t("users.setPasswordSubmit")} onCancel={onClose}>
        <NewPasswordField
          label={t("settings.newPassword")}
          value={password}
          onChange={setPassword}
          error={form.errorOf("password")}
        />
        <p>{t("users.passwordHelp")}</p>
        <OwnAccountWarning user={user} />
      </Form>
    </Dialog>
  );
}

function OwnAccountWarning({ user }: { user: PublicUser }) {
  const { t } = useTranslation();
  const self = useUser();
  return user.id === self.id ? (
    <p>
      <strong>{t("users.ownAccount")}</strong>
    </p>
  ) : null;
}
