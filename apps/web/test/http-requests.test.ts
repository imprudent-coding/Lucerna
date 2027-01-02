import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import type { Result } from "../src/backend/backend.ts";
import { createHttpRequests } from "../src/backend/http-requests.ts";

const PROGRAM = path.join(import.meta.dirname, "../../server/src/main.ts");
const SETUP_CODE = "only-for-this-test";

/** The real server, with an empty folder. */
async function startServer(): Promise<string> {
  const dataDir = mkdtempSync(path.join(tmpdir(), "lucerna-web-"));
  const child = spawn(process.execPath, [PROGRAM], {
    env: {
      PATH: process.env.PATH,
      LUCERNA_PORT: "0",
      LUCERNA_DATA_DIR: dataDir,
      LUCERNA_SETUP_CODE: SETUP_CODE,
    },
  });
  onTestFinished(() => {
    child.kill("SIGKILL");
    rmSync(dataDir, { recursive: true, force: true });
  });
  let text = "";
  for await (const chunk of child.stdout) {
    text += String(chunk);
    const port = /"Server started".*"port":(\d+)/.exec(text)?.[1];
    if (port) return `http://127.0.0.1:${port}`;
  }
  throw new Error("The server did not start");
}

/** What a browser adds to `fetch`: the cookies and the origin. */
function createBrowser(origin: string) {
  const cookies = new Map<string, string>();
  const browserFetch: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set("Origin", origin);
    headers.set("Cookie", [...cookies].map(([name, value]) => `${name}=${value}`).join("; "));
    const response = await fetch(origin + (input as string), { ...init, headers });
    for (const cookie of response.headers.getSetCookie()) {
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
      cookies.set(name, value);
    }
    return response;
  };
  const onSessionEnd = vi.fn();
  return { requests: createHttpRequests({ fetch: browserFetch, onSessionEnd }), onSessionEnd };
}

const answerWith = (respond: () => Response | Promise<Response>) => {
  const onSessionEnd = vi.fn();
  const fetchMock = vi.fn<typeof fetch>(async () => respond());
  return {
    requests: createHttpRequests({ fetch: fetchMock, onSessionEnd }),
    onSessionEnd,
    fetchMock,
  };
};

function valueOf<Value>(result: Result<Value>): Value {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}
const codeOf = (result: Result<unknown>) => (result.ok ? null : result.error.code);

test("every route of the real server answers as the schemas say", { timeout: 30_000 }, async () => {
  const origin = await startServer();
  const { requests, onSessionEnd } = createBrowser(origin);
  expect(valueOf(await requests.getSetupStatus())).toEqual({ needed: true, configured: true });
  expect(valueOf(await requests.getCurrentUser())).toBeNull();
  const ada = { name: "Ada", password: "a long password" };
  expect(codeOf(await requests.setUp({ ...ada, code: "wrong" }))).toBe("wrong_setup_code");
  const admin = valueOf(await requests.setUp({ ...ada, code: SETUP_CODE, language: "it" }));
  expect(admin).toMatchObject({ name: "Ada", role: "administrator", language: "it" });
  expect(valueOf(await requests.getCurrentUser())).toEqual(admin);
  expect(valueOf(await requests.changeOwnAccount({ language: null })).language).toBeUndefined();

  const input = { name: "Bo", password: "another password", role: "gm" } as const;
  const bo = valueOf(await requests.createUser(input));
  expect(codeOf(await requests.createUser(input))).toBe("name_taken");
  expect(valueOf(await requests.listUsers()).users.map(({ name }) => name)).toEqual(["Ada", "Bo"]);
  expect(codeOf(await requests.changeUser(admin.id, { role: "gm" }))).toBe("last_administrator");
  expect(codeOf(await requests.changeUser("nobody", { role: "gm" }))).toBe("not_found");
  valueOf(await requests.setPassword(bo.id, { password: "the third password" }));

  const second = createBrowser(origin);
  expect(codeOf(await second.requests.logIn({ name: "Bo", password: input.password }))).toBe(
    "wrong_credentials",
  );
  valueOf(await second.requests.logIn({ name: "bo", password: "the third password" }));
  expect(codeOf(await second.requests.listUsers())).toBe("forbidden");
  expect(second.onSessionEnd).not.toHaveBeenCalled();
  valueOf(await requests.changeUser(bo.id, { disabled: true }));
  expect(codeOf(await second.requests.listCampaigns())).toBe("not_signed_in");
  expect(second.onSessionEnd).toHaveBeenCalledOnce();
  expect(valueOf(await requests.changeUser(bo.id, { disabled: false })).disabled).toBe(false);

  const campaign = valueOf(await requests.createCampaign({ name: "One", distanceUnit: "feet" }));
  expect(valueOf(await requests.changeCampaign(campaign.id, { name: "Two" }))).toEqual({
    ...campaign,
    name: "Two",
  });
  expect(valueOf(await requests.listCampaigns()).campaigns).toHaveLength(1);
  const metres = { distanceUnit: "metres" } as const;
  expect(valueOf(await requests.changeCampaign(campaign.id, metres))).toMatchObject(metres);

  expect(valueOf(await requests.getPlayersLink(campaign.id))).toBeNull();
  const key = valueOf(await requests.createPlayersLink(campaign.id));
  expect(valueOf(await requests.getPlayersLink(campaign.id))).toBe(key);
  expect(valueOf(await requests.createPlayersLink(campaign.id))).not.toBe(key);
  valueOf(await requests.revokePlayersLink(campaign.id));
  expect(valueOf(await requests.getPlayersLink(campaign.id))).toBeNull();

  valueOf(await requests.deleteCampaign(campaign.id));
  expect(codeOf(await requests.deleteCampaign(campaign.id))).toBe("not_found");

  const change = { currentPassword: "wrong", newPassword: "a new long password" };
  expect(codeOf(await requests.changeOwnPassword(change))).toBe("wrong_password");
  valueOf(await requests.changeOwnPassword({ ...change, currentPassword: ada.password }));
  valueOf(await requests.listUsers());
  valueOf(await requests.logOutEverywhere());
  expect(valueOf(await requests.getCurrentUser())).toBeNull();
  valueOf(await requests.logOut());
  expect(onSessionEnd).not.toHaveBeenCalled();
});

test.each([
  ["no network", () => Promise.reject(new TypeError("Failed to fetch")), "connection_lost"],
  ["a proxy without its server", () => new Response("<h1>", { status: 502 }), "connection_lost"],
  ["an unknown failure", () => new Response("oops", { status: 500 }), "internal_error"],
  [
    "a full disk",
    () => Response.json({ error: { code: "internal_error", params: {} } }, { status: 507 }),
    "disk_full",
  ],
  [
    "an unknown error",
    () => Response.json({ error: { code: "new", params: {} } }, { status: 400 }),
    "internal_error",
  ],
  ["a limit of a proxy", () => new Response("", { status: 413 }), "request_too_large"],
  ["a page instead of an answer", () => new Response("<!doctype html>"), "internal_error"],
  ["an answer with a wrong shape", () => Response.json({ campaigns: [{}] }), "internal_error"],
])("%s is a result", async (_, respond, code) => {
  const { requests, onSessionEnd } = answerWith(respond);
  expect(codeOf(await requests.listCampaigns())).toBe(code);
  expect(codeOf(await requests.getCurrentUser())).toBe(code);
  expect(onSessionEnd).not.toHaveBeenCalled();
});

test.each([null, {}, { code: "blank_text" }, { code: "blank_text", path: ["name"], params: null }])(
  "the broken cause %j is a result",
  async (inner) => {
    const error = { code: "invalid_message", params: { errors: [inner], truncated: false } };
    const { requests } = answerWith(() => Response.json({ error }, { status: 400 }));
    expect(codeOf(await requests.createCampaign({ name: "x" }))).toBe("internal_error");
  },
);

test("an id cannot change the address of a request", async () => {
  const { requests, fetchMock } = answerWith(() => new Response(null, { status: 204 }));
  await requests.deleteCampaign("../users/a?b");
  expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/campaigns/..%2Fusers%2Fa%3Fb");
});

class FakeUpload {
  upload: { onprogress?: (event: object) => void } = {};
  status = 0;
  responseText = "";
  onload = () => {};
  onerror = () => {};
  ontimeout = () => {};
  onabort = () => {};
  open = vi.fn();
  send = vi.fn();
  abort = vi.fn(() => this.onabort());
  answer(status: number, body: object) {
    this.status = status;
    this.responseText = JSON.stringify(body);
    this.onload();
  }
}

async function startUpload(signal?: AbortSignal) {
  const xhr = new FakeUpload();
  const onProgress = vi.fn();
  const onSessionEnd = vi.fn();
  const requests = createHttpRequests({
    createUpload: () => xhr as unknown as XMLHttpRequest,
    onSessionEnd,
  });
  const file = new File(["map"], "Mill 33x20 & more.png");
  const options = { onProgress, ...(signal && { signal }) };
  const result = requests.uploadImage("c1", "map", file, options);
  // It asks who the user is before it starts.
  await new Promise((resolve) => setTimeout(resolve));
  return { xhr, onProgress, onSessionEnd, file, result: () => result };
}

test("an upload sends the file as it is, and tells how much was sent", async () => {
  const { xhr, onProgress, file, result } = await startUpload();
  const address = "/api/campaigns/c1/images?kind=map&name=Mill+33x20+%26+more.png";
  expect(xhr.open).toHaveBeenCalledWith("POST", address);
  expect(xhr.send).toHaveBeenCalledWith(file);
  xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 });
  xhr.upload.onprogress?.({ lengthComputable: false, loaded: 1, total: 0 });
  expect(onProgress.mock.calls).toEqual([[0.25]]);
  const image = { id: "i1", campaignId: "c1", kind: "map", format: "jpeg", name: "", bytes: 9 };
  xhr.answer(201, { image: { ...image, width: 20, height: 10 } });
  expect(valueOf(await result())).toEqual({ id: "i1", width: 20, height: 10 });
});

test("an upload can be refused, lost or cancelled, and finds that the login ended", async () => {
  const refused = await startUpload();
  const error = { code: "file_too_large", params: { maxMegabytes: 50 } };
  refused.xhr.answer(413, { error });
  expect(await refused.result()).toEqual({ ok: false, error });

  const lost = await startUpload();
  lost.xhr.onerror();
  expect(codeOf(await lost.result())).toBe("connection_lost");

  const ended = await startUpload();
  ended.xhr.answer(401, { error: { code: "not_signed_in", params: {} } });
  expect(codeOf(await ended.result())).toBe("not_signed_in");
  expect(ended.onSessionEnd).toHaveBeenCalledOnce();

  const controller = new AbortController();
  const cancelled = await startUpload(controller.signal);
  controller.abort();
  expect(codeOf(await cancelled.result())).toBe("cancelled");
  const late = await startUpload(controller.signal);
  expect(codeOf(await late.result())).toBe("cancelled");
  expect(late.xhr.send).not.toHaveBeenCalled();
});
