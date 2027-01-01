import { randomUUID } from "node:crypto";
import {
  canOpenTable,
  changeUserRequestSchema,
  createUserRequestSchema,
  setPasswordRequestSchema,
  toPublicUser,
  type Role,
  type User,
  type UserResponse,
  type UsersResponse,
} from "@lucerna/schema";
import { hashPassword } from "../passwords.ts";
import { createUser, endLoginsOf, listUsers, StorageError, updateUser } from "../storage/index.ts";
import { notFound, problem, type ApiOptions, type Route } from "./route.ts";

const ADMINISTRATOR: readonly Role[] = ["administrator"];

const isActiveAdministrator = ({ role, disabled }: User) => role === "administrator" && !disabled;

/** What administrators do with the accounts. */
export function userRoutes({ database, endSockets, tables }: ApiOptions): Route[] {
  /** Changes the user and, if `endsLogins` says so, ends the sessions and the sockets. */
  const change = (
    id: string,
    update: (user: User) => User,
    endsLogins: (before: User, after: User) => boolean,
  ): User => {
    const { user, ended } = database
      .transaction(() => {
        let ends = false;
        const user = updateUser(database, id, (before) => {
          const after = update(before);
          ends = endsLogins(before, after);
          return after;
        });
        return { user, ended: ends ? endLoginsOf(database, id) : [] };
      })
      .immediate();
    endSockets(ended);
    if (user.disabled || !canOpenTable(user.role)) tables.closePlayersOf(id);
    return user;
  };
  const hasOtherAdministrator = (id: string) =>
    listUsers(database).entities.some((user) => user.id !== id && isActiveAdministrator(user));

  const userAnswer = (user: User): UserResponse => ({ user: toPublicUser(user) });

  return [
    {
      method: "GET",
      path: "/api/users",
      access: ADMINISTRATOR,
      run() {
        const { entities, unreadable } = listUsers(database);
        const body: UsersResponse = { users: entities.map(toPublicUser), unreadable };
        return { status: 200, body };
      },
    },
    {
      method: "POST",
      path: "/api/users",
      access: ADMINISTRATOR,
      async run({ body, caller }) {
        const { name, password, role } = body(createUserRequestSchema);
        const passwordHash = await hashPassword(password, "known");
        caller();
        try {
          const user = { id: randomUUID(), name, role, disabled: false, passwordHash };
          return { status: 201, body: userAnswer(createUser(database, user)) };
        } catch (error) {
          throw isStorageError(error, "already_exists") ? problem("name_taken") : error;
        }
      },
    },
    {
      method: "PATCH",
      path: "/api/users/:id",
      access: ADMINISTRATOR,
      run({ id, body }) {
        const changes = body(changeUserRequestSchema);
        try {
          const user = change(
            id,
            (before) => {
              const after = { ...before, ...changes };
              if (
                isActiveAdministrator(before) &&
                !isActiveAdministrator(after) &&
                !hasOtherAdministrator(id)
              ) {
                throw problem("last_administrator");
              }
              return after;
            },
            (before, after) => after.disabled || after.role !== before.role,
          );
          return { status: 200, body: userAnswer(user) };
        } catch (error) {
          throw isStorageError(error, "not_found") ? notFound("user", id) : error;
        }
      },
    },
    {
      method: "PUT",
      path: "/api/users/:id/password",
      access: ADMINISTRATOR,
      async run({ id, body, caller }) {
        const { password } = body(setPasswordRequestSchema);
        const passwordHash = await hashPassword(password, "known");
        caller();
        try {
          change(
            id,
            (before) => ({ ...before, passwordHash }),
            () => true,
          );
          return { status: 204 };
        } catch (error) {
          throw isStorageError(error, "not_found") ? notFound("user", id) : error;
        }
      },
    },
  ];
}

const isStorageError = (error: unknown, code: StorageError["code"]) =>
  error instanceof StorageError && error.code === code;
