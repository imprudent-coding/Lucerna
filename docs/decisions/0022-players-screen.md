# 0022: Players' screen

## Context

The players' screen stays open for hours on a TV, without anyone at its computer. A change of scene must
not show a map half loaded, or the tokens of one scene over the image of another, even on a slow line. The server
refuses the old image as soon as the view changes (note 0019). Note 0011 replaces a map at once, which is
right for the GM, who works on it.

## Decision

**Changing map.** With `isInteractive: false`, `update` with another image empties the screen at once, which stays black with "Loading the
map…" until the image is complete. Then everything appears in one frame, with the images of the tokens that have arrived, and the canvas
fades in from black. The first map follows the same path, so nothing is drawn before it.

Until phase 4 the old map stayed while the next one loaded. But nothing could be taken from it any more: the view of the players has only the scene shown
now, and does not say whether another image is of the same scene. A monster hidden or a room covered in the meantime stayed visible, for as long
as the image took or failed.

**Framing** is in the model of the map, and absent for the GM. On the same map the camera goes there in 0.9 seconds; on
another map it is already there. With reduced motion all changes are immediate.
In a hidden page there is no fade.

**What is written.** Only the state of the screen: connecting, no answer, waiting, closed, and a small sign
when the connection has been lost for 6 seconds. The names of the creatures are not shown, because the specification does not say that
the players can read them: a token without an image has the initials, drawn on the canvas. The page writes
nothing in the console. The browser itself does, with addresses that do not open anything without the cookie.

**Full screen and wake lock.** A browser opens the full screen only after a gesture, so a hint says to press F or double-click. It
disappears after 8 seconds, and returns with the pointer. Wake Lock exists only over HTTPS and on `localhost`: with plain HTTP on
the home network, the TV or its computer must be set not to sleep.

## Measurements

Chromium 159 headless without a graphics card, built server, 1920 × 1080.

- At 1 Mbit/s, a scene with an image of 1.3 MB appears 14 s after the command, and one of 6 MB after 61 s. Until then the screen
  is black with its text, and the connection of the table stays alive.
- 6000 commands on 3 scenes, one of 6600 × 4000 pixels, with 2700 views received: always 13 textures with the same scene shown. The
  JavaScript memory goes from 5.7 to 7.7 MB, ever more slowly: what grows is compiled code and the records that the browser keeps of its
  requests.

## Consequences

- On a slow line a change of scene shows a black screen for as long as the image takes. Going back to the scene before loads its image
  again, which the cache of the browser can have.
- With the curtain of phase 4, the next map can be prepared in the same way.
- A page older than the server says to load it again, and does not do it by itself.
