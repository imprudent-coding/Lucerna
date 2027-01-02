// @vitest-environment jsdom
import type { Language } from "@lucerna/schema";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import type { Requests } from "../src/backend/backend.ts";
import { createMemoryBackend, type MemoryData } from "../src/backend/memory-backend.ts";
import { createSampleData } from "../src/backend/sample.ts";
import { createI18n, syncDocument } from "../src/i18n/i18n.ts";
import { readSavedLanguage, saveLanguage } from "../src/i18n/language.ts";

vi.mock("../src/rendering/map-view.ts", () => ({
  createMapView: () => new Promise(() => {}),
}));

// jsdom does not have these.
beforeAll(() => {
  const prototype = HTMLDialogElement.prototype;
  prototype.showModal = function () {
    this.open = true;
  };
  prototype.close = function () {
    this.open = false;
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
  localStorage.clear();
});

const BO = { id: "bo", name: "Bo", role: "gm", disabled: false, password: "the password" } as const;

async function start(
  hash: string,
  {
    change = () => {},
    override = {},
    language = "en",
  }: {
    change?: (data: MemoryData) => void;
    override?: Partial<Requests>;
    language?: Language;
  } = {},
) {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  data.users.push({ ...BO });
  change(data);
  const memory = createMemoryBackend(data);
  const backend = { ...memory, requests: { ...memory.requests, ...override } };
  window.history.replaceState(null, "", `/${hash}`);
  const i18n = createI18n(language);
  syncDocument(i18n);
  render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <App backend={backend} />
      </I18nextProvider>
    </StrictMode>,
  );
  return { memory, data, user: userEvent.setup() };
}

const heading = (name: string) => screen.findByRole("heading", { level: 1, name });
const dialog = () =>
  within(screen.queryByRole("alertdialog") ?? screen.getByRole<HTMLElement>("dialog"));
const findUser = (data: MemoryData, name: string) => data.users.find((user) => user.name === name);

async function choose(user: ReturnType<typeof userEvent.setup>, of: string, action: string) {
  await user.click(await screen.findByRole("button", { name: `Actions for ${of}` }));
  await user.click(screen.getByRole("menuitem", { name: action }));
}

test("an administrator creates an account, and a taken name is explained at its field", async () => {
  const { user, data } = await start("#/users");
  await heading("Accounts");
  await user.click(await screen.findByRole("button", { name: "New account" }));
  expect(dialog().getByText(/^From 12 to 256 characters/)).toBeTruthy();
  await user.type(dialog().getByLabelText("Name"), "bo");
  await user.type(dialog().getByLabelText("Password"), "correct horse");
  await user.click(dialog().getByLabelText("Show the password"));
  expect(dialog().getByLabelText<HTMLInputElement>("Password").type).toBe("text");
  await user.click(dialog().getByRole("button", { name: "Create the account" }));
  const name = dialog().getByLabelText("Name");
  await waitFor(() => expect(name.getAttribute("aria-invalid")).toBe("true"));
  expect(document.activeElement).toBe(name);

  await user.clear(name);
  await user.type(name, "Cleo");
  await user.selectOptions(dialog().getByLabelText("Role"), "Administrator");
  await user.click(dialog().getByRole("button", { name: "Create the account" }));
  expect(await screen.findByText("Account of Cleo created.")).toBeTruthy();
  expect(await screen.findByRole("rowheader", { name: "Cleo" })).toBeTruthy();
  expect(findUser(data, "Cleo")).toMatchObject({
    role: "administrator",
    password: "correct horse",
  });
});

test("an account is disabled after a confirmation, and enabled at once", async () => {
  const { user, data } = await start("#/users");
  await choose(user, "Bo", "Disable");
  expect(dialog().getByText(/logged out at once/)).toBeTruthy();
  expect(dialog().queryByText(/This is your account/)).toBeNull();
  expect(findUser(data, "Bo")?.disabled).toBe(false);
  await user.click(dialog().getByRole("button", { name: "Disable" }));
  expect(await screen.findByRole("cell", { name: "Disabled" })).toBeTruthy();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  await choose(user, "Bo", "Enable");
  await waitFor(() => expect(screen.queryByRole("cell", { name: "Disabled" })).toBeNull());
  expect(findUser(data, "Bo")?.disabled).toBe(false);
});

test("the last administrator can neither be disabled nor change role", async () => {
  const { user, data } = await start("#/users");
  await choose(user, "admin", "Disable");
  expect(dialog().getByText(/This is your account/)).toBeTruthy();
  await user.click(dialog().getByRole("button", { name: "Disable" }));
  expect(await dialog().findByText(/only active administrator/)).toBeTruthy();
  await user.click(dialog().getByRole("button", { name: "Cancel" }));
  await choose(user, "admin", "Change the role…");
  await user.selectOptions(dialog().getByLabelText("Role"), "GM");
  await user.click(dialog().getByRole("button", { name: "Change the role" }));
  expect(await dialog().findByText(/only active administrator/)).toBeTruthy();
  expect(findUser(data, "admin")).toMatchObject({ role: "administrator", disabled: false });
});

test("a new password for another one is set, and for oneself it ends the login", async () => {
  const { user, data } = await start("#/users");
  await choose(user, "Bo", "Set a new password…");
  await user.type(dialog().getByLabelText("New password"), "short{Enter}");
  expect(await dialog().findByText("Too short: at least 12 characters are needed.")).toBeTruthy();
  await user.type(dialog().getByLabelText("New password"), " but longer now{Enter}");
  expect(await screen.findByText("New password set for Bo.")).toBeTruthy();
  expect(findUser(data, "Bo")?.password).toBe("short but longer now");

  await choose(user, "admin", "Set a new password…");
  await user.type(dialog().getByLabelText("New password"), "my own password{Enter}");
  await heading("Log in");
  expect(window.location.hash).toBe("#/login?next=%2Fusers");
  expect(screen.getByText(/^Your session has ended/)).toBeTruthy();
  await user.type(screen.getByLabelText("Name"), "admin");
  await user.type(screen.getByLabelText("Password"), "my own password{Enter}");
  await heading("Accounts");
});

test("the accounts that cannot be read are listed, and a GM sees none", async () => {
  const users = [{ id: "gm", name: "admin", role: "administrator", disabled: false }] as const;
  await start("#/users", {
    override: {
      listUsers: () =>
        Promise.resolve({ ok: true, value: { users: [...users], unreadable: ["broken-1"] } }),
    },
  });
  const row = await screen.findByRole("row", { name: /damaged/ });
  expect(row.textContent).not.toContain("broken-1");
  cleanup();

  await start("#/users", { change: (data) => void (data.currentUserId = "bo") });
  await heading("Accounts");
  expect(await screen.findByText(/permission|allowed/)).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Accounts" })).toBeNull();
});

test("the language is that of the account, or of the browser again", async () => {
  saveLanguage("it");
  const { user, data } = await start("#/settings");
  await heading("Impostazioni");
  const choice = screen.getByLabelText<HTMLSelectElement>("Lingua dell'interfaccia");
  expect(choice.value).toBe("browser");
  await user.selectOptions(choice, "English");
  await heading("Settings");
  expect(findUser(data, "admin")?.language).toBe("en");
  await user.selectOptions(choice, "Italiano");
  await heading("Impostazioni");
  // The browser of the tests is in English.
  await user.selectOptions(choice, "Come il browser");
  await heading("Settings");
  expect(findUser(data, "admin")?.language).toBeUndefined();
  expect(readSavedLanguage()).toBeNull();
});

test("a user changes the password, and the current one must be right", async () => {
  const { user, data } = await start("#/settings", {
    change: (sample) => void (sample.currentUserId = "bo"),
  });
  await heading("Settings");
  const current = screen.getByLabelText("Current password");
  await user.type(current, "wrong");
  await user.type(screen.getByLabelText("New password"), "another password{Enter}");
  expect(await screen.findByText("The current password is wrong.")).toBeTruthy();
  expect(document.activeElement).toBe(current);
  await user.clear(current);
  await user.type(current, "the password{Enter}");
  expect(await screen.findByText(/^Password changed/)).toBeTruthy();
  expect(findUser(data, "Bo")?.password).toBe("another password");
  expect(screen.getByLabelText<HTMLInputElement>("New password").value).toBe("");
});

test("logging out everywhere asks first, and then does not come back", async () => {
  const { user } = await start("#/settings");
  await heading("Settings");
  await user.click(screen.getByRole("button", { name: "Log out everywhere" }));
  await user.click(dialog().getByRole("button", { name: "Log out everywhere" }));
  await heading("Log in");
  expect(window.location.hash).toBe("#/login");
  expect(screen.queryByText(/^Your session has ended/)).toBeNull();
});

test("a logout that closes a table is not taken for a login that ended", async () => {
  const answer = Promise.withResolvers<{ ok: true; value: void }>();
  const { user, memory } = await start("#/settings", {
    override: { logOut: () => answer.promise },
  });
  await heading("Settings");
  await user.click(screen.getByRole("button", { name: "Log out" }));
  act(() => memory.endSession());
  await heading("Settings");
  await act(async () => {
    answer.resolve({ ok: true, value: undefined });
    await answer.promise;
  });
  await heading("Log in");
  expect(window.location.hash).toBe("#/login");
});

test("after too many attempts the button counts the seconds, then works again", async () => {
  const logIn = vi.fn<Requests["logIn"]>(() =>
    Promise.resolve({ ok: false, error: { code: "too_many_attempts", params: { seconds: 2 } } }),
  );
  const { user } = await start("#/login", {
    change: (data) => void delete data.currentUserId,
    override: { logIn },
  });
  await heading("Log in");
  await user.type(screen.getByLabelText("Name"), "admin");
  await user.type(screen.getByLabelText("Password"), "a password{Enter}");
  expect(await screen.findByText("Too many attempts: you need to wait 2 seconds.")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Try again in 2 s" }));
  expect(logIn).toHaveBeenCalledOnce();
  expect(await screen.findByRole("button", { name: "Try again in 1 s" }, { timeout: 2_000 })).toBeTruthy(); // prettier-ignore
  await user.click(await screen.findByRole("button", { name: "Log in" }, { timeout: 3_000 }));
  expect(logIn).toHaveBeenCalledTimes(2);
});

test("the first campaign is created from the empty list, and opens", async () => {
  const { user, data } = await start("#/campaigns", {
    change: (sample) => void (sample.tables = []),
  });
  await screen.findByText("There are no campaigns yet");
  await user.click(screen.getByRole("button", { name: "New campaign" }));
  const unit = dialog().getByLabelText<HTMLSelectElement>("Distances");
  expect(unit.value).toBe("feet");
  await user.selectOptions(unit, "Metres (1.5 m per square)");
  await user.type(dialog().getByLabelText("Name"), "The lost mill{Enter}");
  await heading("The lost mill");
  expect(data.tables[0]?.campaign).toMatchObject({ name: "The lost mill", distanceUnit: "metres" });
});

test("a campaign is changed with what is different only", async () => {
  const changeCampaign = vi.fn<Requests["changeCampaign"]>((id) =>
    Promise.resolve({ ok: true, value: { id, name: "x", distanceUnit: "feet" } }),
  );
  const { user } = await start("#/campaigns", { override: { changeCampaign } });
  await choose(user, "The sunken road", "Name and distances…");
  await user.selectOptions(dialog().getByLabelText("Distances"), "feet");
  await user.click(dialog().getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await choose(user, "The sunken road", "Name and distances…");
  await user.type(dialog().getByLabelText("Name"), " again{Enter}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(changeCampaign.mock.calls).toEqual([
    ["sample", { distanceUnit: "feet" }],
    ["sample", { name: "The sunken road again" }],
  ]);
});

test("a campaign is deleted after saying what is lost, and a failure stays in the dialog", async () => {
  const { user, memory, data } = await start("#/campaigns");
  await choose(user, "The sunken road", "Delete…");
  expect(dialog().getByText(/^You lose its scenes/)).toBeTruthy();
  memory.setOnline(false);
  await user.click(dialog().getByRole("button", { name: "Delete the campaign" }));
  expect(await dialog().findByText(/does not answer/)).toBeTruthy();
  memory.setOnline(true);
  await user.click(dialog().getByRole("button", { name: "Delete the campaign" }));
  expect(await screen.findByText("There are no campaigns yet")).toBeTruthy();
  expect(data.tables).toEqual([]);
});

const later = <Value,>(value: Value) => {
  const answer = Promise.withResolvers<{ ok: true; value: Value }>();
  return {
    promise: answer.promise,
    settle: () =>
      act(async () => {
        answer.resolve({ ok: true, value });
        await answer.promise;
      }),
  };
};

test("a dialog stays open until its request is answered, and sends it once", async () => {
  const answer = later<void>(undefined);
  const deleteCampaign = vi.fn(() => answer.promise);
  const { user } = await start("#/campaigns", { override: { deleteCampaign } });
  await choose(user, "The sunken road", "Delete…");
  const dialogElement = screen.getByRole("alertdialog");
  await user.dblClick(dialog().getByRole("button", { name: "Delete the campaign" }));
  await user.click(dialog().getByRole("button", { name: "Cancel" }));
  act(() => void dialogElement.dispatchEvent(new Event("cancel", { cancelable: true })));
  expect(screen.getByRole("alertdialog")).toBe(dialogElement);
  expect(deleteCampaign).toHaveBeenCalledOnce();
  await answer.settle();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("a form cannot be left while it is sent, and its late answer does not move another page", async () => {
  const answer = later({ id: "sample", name: "New", distanceUnit: "feet" } as const);
  const { user } = await start("#/campaigns", {
    override: { createCampaign: () => answer.promise },
  });
  await user.click(await screen.findByRole("button", { name: "New campaign" }));
  await user.type(dialog().getByLabelText("Name"), "New{Enter}");
  await user.click(dialog().getByRole("button", { name: "Close" }));
  await user.click(dialog().getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("dialog")).toBeTruthy();
  act(() => {
    window.location.hash = "#/settings";
  });
  await heading("Settings");
  await answer.settle();
  expect(window.location.hash).toBe("#/settings");
});

test("enabling an account does not close a dialog opened in the meantime", async () => {
  const answer = later({ ...BO, language: undefined });
  const { user } = await start("#/users", {
    change: (data) => {
      for (const other of data.users) if (other.id === "bo") other.disabled = true;
    },
    override: { changeUser: () => answer.promise },
  });
  await choose(user, "Bo", "Enable");
  await user.click(screen.getByRole("button", { name: "New account" }));
  await user.type(dialog().getByLabelText("Name"), "Cleo");
  await answer.settle();
  expect(dialog().getByLabelText<HTMLInputElement>("Name").value).toBe("Cleo");
});

test("the focus goes to the title when what had it was deleted", async () => {
  const { user } = await start("#/campaigns");
  await choose(user, "The sunken road", "Delete…");
  await user.click(dialog().getByRole("button", { name: "Delete the campaign" }));
  await screen.findByText("There are no campaigns yet");
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
});

test("the language and the logout are asked once, and the notifications go away", async () => {
  const language = later({ ...BO, id: "gm", language: "it" } as const);
  const out = later<void>(undefined);
  const changeOwnAccount = vi.fn(() => language.promise);
  const logOut = vi.fn(() => out.promise);
  const { user } = await start("#/settings", {
    override: {
      changeOwnAccount,
      logOut,
      changeOwnPassword: () => Promise.resolve({ ok: true, value: { ...BO } }),
    },
  });
  await heading("Settings");
  await user.type(screen.getByLabelText("Current password"), "sample-password");
  await user.type(screen.getByLabelText("New password"), "another password{Enter}");
  await screen.findByText(/^Password changed/);
  const choice = screen.getByLabelText<HTMLSelectElement>("Language of the interface");
  await user.selectOptions(choice, "Italiano");
  await user.selectOptions(choice, "English");
  expect(choice.getAttribute("aria-busy")).toBe("true");
  expect(changeOwnAccount).toHaveBeenCalledOnce();
  await language.settle();
  await user.dblClick(await screen.findByRole("button", { name: "Esci" }));
  expect(logOut).toHaveBeenCalledOnce();
  await out.settle();
  await heading("Accedi");
  expect(screen.queryByText(/^Password changed/)).toBeNull();
});

test("when another window logs in as someone else, the page shows that user", async () => {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  data.users.push({ ...BO });
  const memory = createMemoryBackend(data);
  let replace = () => {};
  const i18n = createI18n("en");
  window.history.replaceState(null, "", "/#/campaigns");
  render(
    <I18nextProvider i18n={i18n}>
      <App
        backend={{
          ...memory,
          onSessionEnd: (listener) => {
            replace = () => listener("replaced");
            return () => {};
          },
        }}
      />
    </I18nextProvider>,
  );
  await screen.findByRole("button", { name: "Account of admin" });
  await memory.requests.logIn({ name: "Bo", password: BO.password });
  act(() => replace());
  await screen.findByRole("button", { name: "Account of Bo" });
  expect(screen.getByText(/logged in as Bo/)).toBeTruthy();
  expect(await screen.findByText("There are no campaigns yet")).toBeTruthy();
});
