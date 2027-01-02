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

- Bodies, answers and limits are those of `packages/schema/src/api.ts` (note 0015).
- No promise is ever rejected. A failure is `{ ok: false, error }`, with an error of the routes, of the
  protocol, or one of the few that only a client knows, such as `connection_lost`. Each code has a text in
  `errors`, which `useErrorText()` finds.
- `send` always settles, with `connection_lost` if the answer cannot arrive any more. Otherwise the map
  would wait for ever for a dropped token (note 0011).
- When `send` succeeds, the content already has the change. The other order would send the token back for a
  moment. So the server must send `changes` before `accepted`, or the client must wait for both.
- `createdIds` must reach the client that sent the command. The `accepted` message does not have it yet.
- `closed` is final and has an error, such as a revoked link. The other states recover without help.
- `onSessionEnd` is for a login that ends by itself: `not_signed_in` from a route, or a socket closed with
  `SESSION_ENDED`. The GM then logs in and comes back to the same page. Its reason is `replaced` when another
  window of the browser logged in as someone else: the page then loads that user.

`server-backend.ts` is the one of the application. It joins the tables of note 0018 with `http-requests.ts`,
which makes the requests and checks every answer with its schema. An upload uses `XMLHttpRequest`, because
`fetch` does not tell how much was sent. An answer that is not of the server, such as the error page of a proxy,
becomes `connection_lost` or `internal_error`.

`memory-backend.ts` runs in the page and applies commands with `packages/table`. Tests use it, the preview
can, and `pnpm dev` does at `/?sample` and `/?empty`. It checks owners and roles and gives the players only
their view and its files, as the server must. A test checks that it is not in the build of the application,
because a simulated login would look like a real one.

The demo of light and vision is only in the preview.

### One user for all the windows

The windows of a browser share the cookie, so a login in one changes who the others are. `server-backend.ts`
remembers the user that the page shows.

- A `BroadcastChannel` tells the other windows about each login and logout.
- Before each request that needs a login, and before a table connects again, it asks `/api/me`. If the user is
  another one, the request is not sent. The same happens when a window becomes visible.
- A login that arrives between that answer and the request, some milliseconds, is not noticed. Only the
  server could exclude it, if each request said whose it is.

### Forms

`useForm` and `Form` send a form, put each error under the field it is about, and give that field the focus.
After too many attempts the button counts the seconds. `useLoaded` and `Loaded` are for a list asked from the
server.

A dialog cannot be closed while its request is running, so the answer finds the dialog that asked. The answer to a
form of a page that was left does nothing. `useBusy` ignores what is asked twice, as with a double click.

### Addresses

| Address                       | Page                               |
| ----------------------------- | ---------------------------------- |
| `/#/login`, `/#/login?next=…` | Login, then the page that asked it |
| `/#/setup`                    | First start                        |
| `/` or `/#/campaigns`         | Campaigns                          |
| `/#/campaigns/<id>`           | GM screen                          |
| `/#/users`                    | Accounts, for the administrators   |
| `/#/settings`                 | Settings of one's own account      |
| `/#/players/<key>`            | Players' screen                    |

They are after the `#`, in one file without a library, `routes.ts`. The browser never sends that part:

- the server and GitHub Pages need only one HTML file, and every address survives a reload;
- **the key of the players' screen does not end in server logs, proxies or the `Referer`**. The server
  implementation must keep it so: the key goes in the first message of the socket, or in the body of a
  request that gives a cookie for the images, never in an address. It stays in the history of that browser,
  which is why the link can be revoked.

`next` is read as one of these addresses and accepted only for a campaign, the accounts and the settings, so it cannot lead to another site.
Note 0014 prefers real files for the pages of the preview. That still holds for its own pages: the campaigns
have no file, as their ids are not known.

### GM screen

To add something, create a folder. `import.meta.glob` finds it, and no shared file changes except the
translations.

- `gm/tools/<id>/index.tsx` exports by default a `GmTool`. A `mode` is what the pointer does, one at a time,
  and can render `Active` over the map. An `action` does one thing at once.
- `gm/panels/<id>/index.tsx` exports by default a `GmPanel`, a tab of the panel on the right.
- `gm/token-actions/<id>/index.tsx` exports by default a `TokenAction`, an entry of the menu of a token. The
  menu opens with the right button, the menu key or T. `group` is what it does for several selected tokens. A double click or Enter runs the first one with `isMain`.
- `order` places it. Modes start from 10, actions from 110.

All use `useGm()`: state, scene on the map, tokens, selection, map view, active tool, `send`, which also shows
the errors, and `moveTokens`. Inside a tool or a panel:

- `useMapEvents` gives clicks, double clicks, the context menu, drags and the free pointer with the position on
  the map, and the movements of the camera. Who takes the start of a drag has all of it, and is told that it was
  cancelled also when the tool changes.
- `MapOverlay` draws the shapes of note 0011, under or over the tokens. It is not SVG any more: that had to take the
  pointer from the map, which then did not zoom, and was a second way to draw.
- `useMapCursor` chooses the cursor.
- `useShortcuts` adds keys. It is silent while the user types, in menus, and while a dialog is open. The tabs
  keep only the arrows, Home and End. The "Shortcuts" panel lists the keys active now, and what Shift and the space bar do
  with the pointer.

**Who comes first.** A key or an event that several parts want goes to the active tool, then to the panel, then to
the page. `GmPage` marks each part with `LayerContext`, because the order in which React runs the effects puts
children before their parents and changes when something registers again.

**Layout.** Tools and panel stand beside the map and not over it, so that the whole map can be seen and every
token reached. The map takes all the rest and grows when the panel closes. The panel is 22 rem wide and as
high as the window, for the combat tools of phase 4.

The held space bar moves the map with every tool. `SceneMap` listens to it, because shortcuts know only when a key
goes down. It also tries again the images that failed when its `connection` returns.

A moved token appears in its new place before the answer, and goes back if the move is refused.

A click that is not on a token goes to the doors before it empties the selection (note 0026). The key O is theirs.

**Several tokens.** `selected` of `useGm()` has all of them. Shift with a click adds or takes away one, on the map and in the
panel, and Shift with a drag from an empty place draws a rectangle. They stop together at the border, to keep their places.
In a group H only hides and U shows, so nobody is shown by mistake. `set_tokens_hidden` changes them all at once.

**Tools with the arrows.** With `usesArrows`, as while placing creatures, no token is selected and none can be, or the arrows
would move it, for the players too. `canSelect` of `useGm()` says it, and `use-selection.ts` holds the rule.

### The players' screen, for the GM

- **What they see** is always in the top bar, which also changes it. The map has a badge and a border: solid if the players
  see that scene, dashed if only the GM does.
- **Who follows.** A GM who was on the scene of the players goes with them to the new one. One who was preparing another
  stays there.
- **A scene whose grid is not set** is shown only after a question.
- **Framing** is a tool: a drag, or Enter for what the GM sees. It works only on the scene that the players see, where the area
  stays drawn. What covers the whole map is sent as no framing. The TV also shows what is around the area, if its proportions
  are different.
- **The link** is asked when the "Players" panel opens, and again when the window or the panel gets the focus, and before creating one: another window can have made it, and a new one
  would close its screens. It is copied with the old command of the browser without HTTPS, where there is no `navigator.clipboard`.

### Components and style

`components/` has the shared components, without a library: dialogs are the native `<dialog>`, which keeps and
gives back the focus. An open dialog makes the rest of the page inert, the top layer too, so the notifications
move inside it, after its buttons and never over them. An error of a confirmation is shown in the confirmation. The players' screen has no
notifications at all. Colors and measures are variables in `theme.css`.

## Consequences

- Links to a part of a page, such as `#chapter`, cannot be used.
- Without a scene in the address, the GM screen shows that of the players, or the first one.
