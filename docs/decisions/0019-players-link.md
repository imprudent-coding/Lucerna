# 0019: Link of the players' screen

## Context

The players' screen is opened by a link, without an account: typically on a TV, often from the same browser
where the GM is logged in. The link belongs to the campaign and stays the same until the GM revokes or replaces it.
Who has it must see what that screen shows, and nothing else. This note completes 0018, which left no key valid.

## Decision

### The key

- **32 random bytes**, 43 characters in the address `/#/players/<key>` (note 0016). It cannot be guessed.
- **It has its own table, `players_links`,** with at most one row for a campaign. It is not in the data of the
  campaign, which every GM window receives with the state.
- **It is stored as it is.** The link is opened again on other days, so the GM must be able to read it
  again. A hash would allow showing it only once, and then each lost link would mean a new one, against the
  specification. Encrypting it would help only with a key kept elsewhere: one more setting, and links lost with
  it. The gain would be small, because who can read the database already reads every campaign in it, with what the players must not
  see. After a stolen backup, replacing the links is enough.
- **It works while the owner can run campaigns.** Disabling the account or making it a player closes its players' screens,
  as nobody could revoke their links any more. A new password does not. This can change back, so the screens close
  with 1013 and go on trying, at most 15 seconds apart. Meanwhile they keep the last image, as when the connection is lost. Their key has the
  same answer as too many wrong ones, which does not say why. A link revoked in the meantime is final.

| Route, for the owner only                | What it does                                       |
| ---------------------------------------- | -------------------------------------------------- |
| `GET /api/campaigns/:id/players-link`    | `{ key }`, null without a link                     |
| `POST /api/campaigns/:id/players-link`   | A new key, in place of the old one if there is one |
| `DELETE /api/campaigns/:id/players-link` | No link                                            |

Campaigns are created without a link. `POST` and `DELETE` close the open players' screens with 4004, `TABLE_CLOSED`, like a
deleted campaign. The page says that the link is no longer valid and does not try again.

### The socket

The players' screen has its own path, `/ws/players`, where the session cookie is not read. So nothing that
happens to the login of the same browser can touch it. There a connection can only present a key, and on
`/ws` it can only open a campaign. The `Origin` is checked on both. Everything sent after the key is
answered `forbidden`.

### The images

Before its socket, the page sends the key in the body of `POST /api/players-screens`. The answer has an `id` and a
cookie, and the images are at `/api/players-screens/<id>/images/<image>`.

- **A cookie** works with `fetch`, which the map uses, and with `<img>`, without changing either. With a
  header, the page would have to download each image before giving it to the map, and `<img>` would need a
  more open content policy.
- **The address has nothing secret.** The `id` is random, belongs to the link and changes with it. Logs of a proxy and the `Referer` can
  show it: without the cookie it opens nothing. The key is after the `#`, which browsers never send.
- **The cookie is sent only to that path.** So a GM, and screens of several campaigns, can share the browser: each
  has its own. It is `HttpOnly`, `SameSite=Strict` and, over HTTPS, `Secure` with the prefix `__Secure-`. `__Host-` does
  not allow a path.
- **Its value is an HMAC of the `id` made with the key.** It does not reveal the key, and there is nothing
  more to store: it survives a restart and dies with the link. It has no expiry of its own, as it would stop a
  screen in the middle of a long session, and ends with the browser.
- **The server checks at each request** that the link exists, that the cookie is its own, that a players' screen of the
  campaign is open, and that the image is in the last view sent to it. All the screens of a link receive the same views.
  Anything else has the answer of an image that does not exist. `no-cache` (note 0017) makes the browser ask again even for an image
  that it has, so after a revocation it cannot show it again.

**Fading from one image to another.** An image that is no longer in the view is refused at once, also during the fade. It does not
matter: the page has already decoded the old image and keeps it while it is drawn, without asking for it again. Only the new
one is loaded, and the view that names it arrives after the server allows it. If the GM changes twice
in a hurry, the image in the middle may be refused, but the page no longer needs it.

**An image already being sent** when the link is revoked arrives whole: the screen had the right to it when it
asked. The page is closed by then and does not show it.

### Limits

| What                                        | Limit                   | Beyond it                                  |
| ------------------------------------------- | ----------------------- | ------------------------------------------ |
| Connections that have not shown a right key | 20                      | The oldest is cut, and the new one enters  |
| From the connection to the key              | 5 s                     | Closed                                     |
| Players' screens on the campaigns of a user | 20                      | Closed with 1013: the client tries again   |
| Wrong keys from a network                   | 20, then one every 10 s | `too_many_attempts`, or 1013 on the socket |

- **A right key is accepted even beyond the last limit.** The TV often has the same address as everyone else, and
  someone else's mistakes must not keep it out. The limit does not slow down
  who guesses, which would be hopeless anyway: it only stops a broken program from being told for ever that its key is wrong.
- **Cutting the oldest** works because a real screen shows its key at once. Who opens many silent
  connections and keeps them loses them, and keeps out neither the screens nor the GMs. A continuous flood is another
  matter: with about 200 new connections per second, a screen is cut before it can show its key, and new
  screens stay out until the flood ends. Those already open stay. If all 100 places are taken, a
  stranger gives up the place first.

## Consequences

- Who has the link can pass it on. The GM does not see how many screens are open.
- A browser that deletes its cookies while the screen is open cannot load new images until the page is
  loaded again.
- With the vision mode `frozen` of phase 4, `Tables.viewOfPlayers` must give the last view before it, or the
  images of a screen that reconnects would be refused.
- The illustration of the curtain and the videos of the effects follow the same rule as soon as the view names them.
