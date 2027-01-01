# 0016: Application shell

## Context

The screens of phase 2 are written by different tasks, and must run on the server and in the public
preview, which has no server. They need one way to reach the data, addresses, and a GM screen that can
grow without everyone changing the same files.

## Decision

### The backend

`apps/web/src/backend/backend.ts` is all that the screens know of the server. They get it with
`useBackend()`. It has two parts.

- **`requests`**: setup, login, accounts, campaigns and upload of images.
- **Tables**: `openGmTable(campaignId)` has the `TableState` and `send(command)`;
  `openPlayersTable(key)` has only the players' view. `useTable(table)` connects while a component is
  shown, and gives the state of the connection with the last content.

Rules for every implementation:

- No promise is ever rejected. A failure is `{ ok: false, error }`, with an error of the protocol or one
  of those listed there. Each code has a text in `errors`, which `useErrorText()` finds.
- `send` always settles, with `connection_lost` if the answer cannot arrive any more. Otherwise the map
  would wait for ever for a dropped token (note 0011).
- When `send` succeeds, the content already has the change. The other order would send the token back for a
  moment. So the server must send `changes` before `accepted`, or the client must wait for both.
- `createdIds` must reach the client that sent the command. The `accepted` message does not have it yet.
- `closed` is final and has an error, such as a revoked link. The other states recover without help.
- `onSessionEnd` is for a login that ends by itself. The GM then logs in and comes back to the same page.

`memory-backend.ts` runs in the page and applies commands with `packages/table`. Tests and `pnpm dev` use
it, and the preview can. It checks owners and roles and gives the players only their view and its files, as
the server must.

**Until the server implementation exists**, the production build shows only the page with the state of the
server and the link to the demo, because a simulated login would look like a real one. A test checks that
the simulated backend is not in that build. The task that adds the server one passes it to `App` in
`main.tsx`, and deletes `HomePage.tsx` and `ServerStatus.tsx`. The demo stays at `/demo`.

### Addresses

| Address                       | Page                               |
| ----------------------------- | ---------------------------------- |
| `/#/login`, `/#/login?next=…` | Login, then the page that asked it |
| `/#/setup`                    | First start                        |
| `/` or `/#/campaigns`         | Campaigns                          |
| `/#/campaigns/<id>`           | GM screen                          |
| `/#/players/<key>`            | Players' screen                    |

They are after the `#`, in one file without a library, `routes.ts`. The browser never sends that part:

- the server and GitHub Pages need only one HTML file, and every address survives a reload;
- **the key of the players' screen does not end in server logs, proxies or the `Referer`**. The server
  implementation must keep it so: the key goes in the first message of the socket, or in the body of a
  request that gives a cookie for the images, never in an address. It stays in the history of that browser,
  which is why the link can be revoked.

`next` is read as one of these addresses and accepted only for a campaign, so it cannot lead to another site.
Note 0014 prefers real files for the pages of the preview. That still holds for its own pages: the campaigns
have no file, as their ids are not known.

### GM screen

To add a tool or a panel, create a folder. `import.meta.glob` finds it, and no shared file changes except the
translations.

- `gm/tools/<id>/index.tsx` exports by default a `GmTool`. A `mode` is what the pointer does, one at a time,
  and can render `Active` over the map. An `action` does one thing at once.
- `gm/panels/<id>/index.tsx` exports by default a `GmPanel`, a tab of the panel on the right.
- `order` places it. Modes start from 10, actions from 110.

Both use `useGm()`: state, scene on the map, tokens, selection, map view, `send`, which also shows the errors,
and `moveTokens`.

**Keys** go through `useShortcuts`, which any component can call. There is one listener. It is silent while the
user types, in menus and tabs, and while a dialog is open. The "Shortcuts" panel lists the keys active now.

**Layout.** Tools and panel stand beside the map and not over it, so that the whole map can be seen and every
token reached. The map takes all the rest and grows when the panel closes. The panel is 22 rem wide and as
high as the window, for the combat tools of phase 4.

A moved token appears in its new place before the answer, and goes back if the move is refused.

### Components and style

`components/` has the shared components, without a library: dialogs are the native `<dialog>`, which keeps and
gives back the focus. Colors and measures are variables in `theme.css`.

## Consequences

- Links to a part of a page, such as `#chapter`, cannot be used.
- The screen shows the scene of the players, or the first one. Choosing another scene to prepare is for a later
  task, which can add it to the address.
- The pages of accounts and campaigns have only what the addresses need. Their tasks complete them.
