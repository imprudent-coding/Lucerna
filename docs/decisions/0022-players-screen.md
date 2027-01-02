# 0022: Players' screen

## Context

The players' screen stays open for hours on a TV, without anyone at its computer. A change of scene must
not show an empty map, a map half loaded, or the tokens of one scene over the image of another, even on a slow line. The server
refuses the old image as soon as the view changes (note 0019). Note 0011 replaces a map at once, which is
right for the GM, who works on it.

## Decision

**Changing map.** With `isInteractive: false`, `update` with another image only prepares it. The model, the image
and those of its tokens wait beside what is shown, which stays as it was. When the image is complete everything
changes in one frame. If the GM goes back in the meantime, what was being prepared is dropped. The first map follows the same
path, so nothing is drawn before it.

The fade uses a copy of the canvas, made just before the change and placed over it with a CSS animation. Two
views, one over the other, would need two WebGL contexts, each with a canvas as large as a 4K screen, and a cheap TV can
refuse the second. So the textures of the old map are freed when the fade begins. Both maps are in the graphics memory only for a moment.

**Framing** is in the model of the map, and absent for the GM. On the same map the camera goes there in 0.9 seconds; on
another map it is already there. With reduced motion all changes are immediate.
In a hidden page there is no fade: the animation would not end, and each change would leave a copy of the canvas in memory.

**What is written.** Only the state of the screen: connecting, no answer, waiting, closed, and a small sign
when the connection has been lost for 6 seconds. The names of the creatures are not shown, because the specification does not say that
the players can read them: a token without an image has the initials, drawn on the canvas. The page writes
nothing in the console. The browser itself does, with addresses that do not open anything without the cookie.

**Full screen and wake lock.** A browser opens the full screen only after a gesture, so a hint says to press F or double-click. It
disappears after 8 seconds, and returns with the pointer. Wake Lock exists only over HTTPS and on `localhost`: with plain HTTP on
the home network, the TV or its computer must be set not to sleep.

## Measurements

Chromium 159 headless without a graphics card, built server, 1920 × 1080.

- At 1 Mbit/s, a scene with an image of 1.3 MB appears 14 s after the command, and one of 6 MB after 61 s. Until then the old one
  does not change by a pixel, and the connection of the table stays alive.
- 6000 commands on 3 scenes, one of 6600 × 4000 pixels, with 2700 views received: always 13 textures with the same scene shown. The
  JavaScript memory goes from 5.7 to 7.7 MB, ever more slowly: what grows is compiled code and the records that the browser keeps of its
  requests.

## Consequences

- While a map loads, the changes of the new scene are not seen, and the old one is still. So a token that the GM
  hides on the old scene in the meantime stays visible until the next map replaces it. The page cannot remove it: the
  server sends only the scene that is shown, where the tokens of the old one are all missing, hidden or not. To hide
  something in time, hide it before changing scene.
- With the curtain of phase 4, the next map can be prepared in the same way.
- A page older than the server says to load it again, and does not do it by itself.
