import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import type { ReadStream } from "node:tty";
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  setPasswordRequestSchema,
} from "@lucerna/schema";
import { openExistingDatabase } from "./database.ts";
import { hashPassword } from "./passwords.ts";
import { findUserByName, listUsers, setPassword } from "./storage/index.ts";

/**
 * Gives an administrator a new password, enables the account and ends its sessions. Works beside a
 * server that is running. The name is in the arguments, and the password never is: it would stay in
 * the history of the terminal and in the list of the programs.
 */
export async function resetPassword(
  dataDir: string,
  words: readonly string[],
  input: ReadStream,
  output: Writable,
): Promise<void> {
  const database = openExistingDatabase(dataDir);
  try {
    const [name] = words;
    const user = name !== undefined && words.length === 1 && findUserByName(database, name);
    if (!user || user.role !== "administrator") {
      const names = listUsers(database)
        .entities.filter(({ role }) => role === "administrator")
        .map(({ name }) => JSON.stringify(name));
      throw new Error(
        `Write reset-password and the name of an administrator, in quotes if it has spaces: ${names.join(", ") || "there is none"}`,
      );
    }
    const typed = await readPassword(input, output);
    const parsed = setPasswordRequestSchema.safeParse({ password: typed });
    if (!parsed.success) {
      throw new Error(
        `The password must have from ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters`,
      );
    }
    const passwordHash = await hashPassword(parsed.data.password, "known");
    setPassword(database, user.id, passwordHash, { disabled: false });
    output.write(`${user.name} can sign in with the new password. The old sessions have ended\n`);
  } finally {
    database.close();
  }
}

/** The first line. At a terminal it asks for it, and does not show what is typed. */
function readPassword(input: ReadStream, output: Writable): Promise<string> {
  const terminal = input.isTTY;
  if (terminal) output.write("New password, which is not shown: ");
  const nowhere = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({ input, output: nowhere, terminal });
  return new Promise((resolve, reject) => {
    lines.once("line", (line) => {
      resolve(line);
      lines.close();
    });
    // After a line this does nothing. Without one, it is the end of the input or Ctrl-C.
    lines.once("close", () => {
      if (terminal) output.write("\n");
      reject(new Error("No password was given"));
    });
  });
}
