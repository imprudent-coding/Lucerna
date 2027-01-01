// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode, useState, type ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { Result } from "../src/backend/backend.ts";
import { Button, IconButton } from "../src/components/buttons.tsx";
import { ConfirmDialog, Dialog } from "../src/components/dialogs.tsx";
import { NumberField, Select, TextField } from "../src/components/fields.tsx";
import { MenuButton } from "../src/components/menu.tsx";
import { NotificationsProvider, useNotify } from "../src/components/notifications.tsx";
import { ErrorBoundary } from "../src/components/states.tsx";
import { Tabs } from "../src/components/tabs.tsx";
import { createI18n } from "../src/i18n/i18n.ts";

// jsdom does not have these. The focus, which the browser handles, is not tested here.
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
  vi.restoreAllMocks();
});

function show(content: ReactNode, language: "en" | "it" = "en") {
  render(
    <StrictMode>
      <I18nextProvider i18n={createI18n(language)}>{content}</I18nextProvider>
    </StrictMode>,
  );
  return userEvent.setup();
}

test("a busy button ignores the clicks and does not submit", async () => {
  const onClick = vi.fn();
  const onSubmit = vi.fn();
  const user = show(
    <form onSubmit={onSubmit}>
      <Button type="submit" isBusy onClick={onClick}>
        {"Go"}
      </Button>
    </form>,
  );
  await user.click(screen.getByRole("button", { name: "Go" }));
  expect(onClick).not.toHaveBeenCalled();
  expect(onSubmit).not.toHaveBeenCalled();
});

test("an icon button has a name and tells its key", () => {
  show(<IconButton label="Zoom" icon={null} shortcut="+" />);
  const button = screen.getByRole("button", { name: "Zoom" });
  expect(button.getAttribute("aria-keyshortcuts")).toBe("+");
});

test("a field is tied to its label, hint and error", async () => {
  const onChange = vi.fn();
  const user = show(
    <TextField label="Name" hint="A hint" error="Wrong" value="" onChange={onChange} />,
  );
  const field = screen.getByLabelText("Name");
  const ids = field.getAttribute("aria-describedby")?.split(" ") ?? [];
  expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual(["A hint", "Wrong"]);
  expect(field.getAttribute("aria-invalid")).toBe("true");
  await user.type(field, "x");
  expect(onChange).toHaveBeenCalledWith("x");
});

test("a number field gives numbers, null when empty, and follows its value", async () => {
  const onChange = vi.fn();
  function Example() {
    const [value, setValue] = useState<number | null>(3);
    const change = (next: number | null) => {
      onChange(next);
      setValue(next);
    };
    return (
      <>
        <NumberField label="Size" value={value} onChange={change} />
        <Button onClick={() => setValue(7)}>{"Seven"}</Button>
      </>
    );
  }
  const user = show(<Example />);
  const field = screen.getByLabelText<HTMLInputElement>("Size");
  await user.clear(field);
  expect(onChange).toHaveBeenLastCalledWith(null);
  await user.type(field, "1.50");
  expect(onChange).toHaveBeenLastCalledWith(1.5);
  expect(field.value).toBe("1.50");
  await user.click(screen.getByRole("button"));
  expect(field.value).toBe("7");
});

test("a select gives the value of the option", async () => {
  const onChange = vi.fn();
  const options = [
    { value: "a", label: "First" },
    { value: "b", label: "Second" },
  ] as const;
  const user = show(<Select label="Pick" value="a" options={options} onChange={onChange} />);
  await user.selectOptions(screen.getByLabelText("Pick"), "Second");
  expect(onChange).toHaveBeenCalledWith("b");
});

test("a dialog has the name of its title, and closes from the button and with Escape", async () => {
  const onClose = vi.fn();
  const user = show(
    <Dialog title="Edit" onClose={onClose}>
      <p>{"Text"}</p>
    </Dialog>,
    "it",
  );
  const dialog = screen.getByRole<HTMLDialogElement>("dialog", { name: "Edit" });
  expect(dialog.open).toBe(true);
  await user.click(screen.getByRole("button", { name: "Chiudi" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  // The browser sends this event for Escape.
  const cancel = new Event("cancel", { cancelable: true });
  act(() => void dialog.dispatchEvent(cancel));
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(cancel.defaultPrevented).toBe(true);
});

test("a confirmation waits for the result, and shows an error inside", async () => {
  const answers = [
    Promise.withResolvers<Result<unknown>>(),
    Promise.withResolvers<Result<unknown>>(),
  ] as const;
  const onConfirm = vi.fn<() => Promise<Result<unknown>>>();
  for (const { promise } of answers) onConfirm.mockReturnValueOnce(promise);
  const onClose = vi.fn();
  const user = show(
    <ConfirmDialog title="Delete?" confirmLabel="Delete" onConfirm={onConfirm} onClose={onClose}>
      <p>{"Forever"}</p>
    </ConfirmDialog>,
  );
  const button = screen.getByRole("button", { name: "Delete" });
  await user.click(button);
  await user.click(button);
  expect(onConfirm).toHaveBeenCalledOnce();
  await act(async () => {
    answers[0].resolve({ ok: false, error: { code: "connection_lost", params: {} } });
    await answers[0].promise;
  });
  expect(onClose).not.toHaveBeenCalled();
  const dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByRole("alert").textContent).toContain("does not answer");

  await user.click(button);
  expect(screen.queryByRole("alert")).toBeNull();
  await act(async () => {
    answers[1].resolve({ ok: true, value: null });
    await answers[1].promise;
  });
  expect(onClose).toHaveBeenCalledOnce();
});

test("the notifications are inside the last open dialog, then back in the page", async () => {
  function Example() {
    const [open, setOpen] = useState(0);
    return (
      <>
        <Button onClick={() => setOpen(1)}>{"open"}</Button>
        {open > 0 && (
          <Dialog title="First" onClose={() => setOpen(0)}>
            <Notifier />
            <Button onClick={() => setOpen(2)}>{"again"}</Button>
            {open > 1 && (
              <Dialog title="Second" onClose={() => setOpen(1)}>
                <p>{"Text"}</p>
              </Dialog>
            )}
          </Dialog>
        )}
      </>
    );
  }
  const user = show(
    <NotificationsProvider>
      <Example />
    </NotificationsProvider>,
  );
  const region = () => screen.getByRole("status");
  expect(region().closest("dialog")).toBeNull();
  await user.click(screen.getByRole("button", { name: "open" }));
  await user.click(screen.getByRole("button", { name: "again" }));
  const second = screen.getByRole("dialog", { name: "Second" });
  await user.click(screen.getByRole("button", { name: "info" }));
  expect(within(second).getByText("Saved")).toBeTruthy();
  pressEscape(second);
  expect(region().closest("dialog")).toBe(screen.getByRole("dialog", { name: "First" }));
  pressEscape(screen.getByRole("dialog", { name: "First" }));
  expect(region().closest("dialog")).toBeNull();
});

/** As Escape does. */
function pressEscape(dialog: HTMLElement) {
  act(() => void dialog.dispatchEvent(new Event("cancel")));
}

test("a menu works with the keyboard and gives the focus back", async () => {
  const onSelect = vi.fn();
  const user = show(
    <MenuButton
      label="Options"
      items={[
        { label: "One", onSelect: vi.fn() },
        { label: "Two", onSelect: vi.fn(), isDisabled: true },
        { label: "Three", onSelect, isChecked: true },
      ]}
    >
      {"…"}
    </MenuButton>,
  );
  const button = screen.getByRole("button", { name: "Options" });
  await user.tab();
  await user.keyboard("{Enter}");
  expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "One" }));
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: "Three" }));
  await user.keyboard("{ArrowDown}{ArrowUp}{Enter}");
  expect(onSelect).toHaveBeenCalledOnce();
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(button);

  await user.click(button);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
  await user.click(button);
  await user.click(button);
  expect(screen.queryByRole("menu")).toBeNull();
  await user.click(button);
  await user.click(document.body);
  expect(screen.queryByRole("menu")).toBeNull();
});

test("the arrow keys go through the tabs", async () => {
  function Example() {
    const [id, setId] = useState("a");
    const tabs = ["a", "b", "c"].map((id) => ({ id, label: `Tab ${id}`, content: `Text ${id}` }));
    return <Tabs label="Parts" tabs={tabs} selectedId={id} onSelect={setId} />;
  }
  const user = show(<Example />);
  await user.tab();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("tabpanel", { name: "Tab b" }).textContent).toBe("Text b");
  await user.keyboard("{ArrowRight}{ArrowRight}");
  expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Tab a", selected: true }));
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByRole("tabpanel").textContent).toBe("Text c");
});

function Notifier() {
  const notify = useNotify();
  return (
    <>
      <Button onClick={() => notify.info("Saved")}>{"info"}</Button>
      <Button onClick={() => notify.error({ code: "forbidden", params: {} })}>{"error"}</Button>
    </>
  );
}

test("an information goes away by itself, and an error when it is closed", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  show(
    <NotificationsProvider>
      <Notifier />
    </NotificationsProvider>,
    "it",
  );
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
  const info = screen.getByRole("status");
  const error = screen.getByRole("alert");
  await user.click(screen.getByRole("button", { name: "info" }));
  await user.click(screen.getByRole("button", { name: "error" }));
  await user.click(screen.getByRole("button", { name: "error" }));
  expect(info.textContent).toBe("Saved");
  expect(error.textContent).toBe("Non hai il permesso di farlo.");
  act(() => void vi.advanceTimersByTime(60_000));
  expect(info.textContent).toBe("");
  expect(error.textContent).not.toBe("");
  await user.click(screen.getByRole("button", { name: "Chiudi" }));
  expect(error.textContent).toBe("");
});

test("a component that throws leaves a page that says so", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const Broken = () => {
    throw new Error("broken");
  };
  show(
    <ErrorBoundary>
      <Broken />
    </ErrorBoundary>,
  );
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Something went wrong");
});
