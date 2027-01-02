# 0017: Images

## Context

GMs upload maps and pictures of tokens, found anywhere. A file can be hostile, can say where a photo was
taken, and can be much larger once decoded. The players' screen must never open the next map or a hidden
token. All of this runs on a small computer at home.

## Decision

### Library: sharp

`sharp` 0.35, at an exact version, which decodes and encodes with libvips. It converts a map in a fraction of
a second using little memory, and every release has ready binaries for Linux (glibc and musl), macOS and
Windows, on x64 and arm64, without an install script. Decoders written in JavaScript hold the whole image in memory and block the
server; ImageMagick would be a program to install in the image.

- **Licenses.** sharp is Apache-2.0. libvips and some libraries inside its binary are LGPL-3.0-or-later,
  the others have permissive licenses, and cairo can also be used under the LGPL: all fit the AGPL-3.0.
  libvips is a separate file that can be replaced. Its `README.md` lists every library, and the base image
  has the text of the LGPL in `/usr/share/common-licenses`. The sources are in `lovell/sharp-libvips`.
- **What it can read.** libvips also opens SVG, PDF, TIFF and more. `convert.ts` blocks every reader, then
  allows only PNG, JPEG and WebP.

**Files for production**, besides those of note 0009, in `apps/server/node_modules`: `sharp` (`package.json`,
`LICENSE`, `dist`), `detect-libc`, `semver`, `@img/colour`, `@img/sharp-linux-x64` and
`@img/sharp-libvips-linux-x64`, or the two with `arm64`. They must be real folders next to each other. They take 20 MB.

### Upload

`POST /api/campaigns/:id/images?kind=map&name=Mill%2033x20.png`, with the file as the body. `kind` is `map` or
`token`. The body goes to the disk as it arrives. A raw body needs no library, unlike a multipart one.

| `IMAGE_LIMITS` in `packages/schema` | Map         | Token       |
| ----------------------------------- | ----------- | ----------- |
| File                                | 50 MB       | 20 MB       |
| Longest side                        | 16,384 px   | 16,384 px   |
| Pixels                              | 50 millions | 50 millions |

- **The size of the file** is checked before the first byte if the browser declares it, and while receiving.
  The rest of a refused file is read and thrown away: closing the connection would hide the error.
- **The format** is read from the content. An animation is refused by looking for its marks, because
  the library would silently show its first frame.
- **The pixels** are read from the header, before decoding.
- **Slow files.** Each scan of a progressive JPEG goes over the whole image, even if it is empty: a valid file of
  1 MB with 2,646 scans took a minute and a half, and nothing stops libvips once it has started. So scans are
  counted before decoding, and a file with more than 100 is refused like a damaged one. Real ones have about ten.
  The count follows the markers as libjpeg does. A PNG can have at most 50 compressed texts before its pixels,
  because each one can expand to 8 MB. For the rest of PNG and WebP the pixels are enough of a limit.
- **A damaged file** is refused if something is missing. Small mistakes that every program accepts are not.
- **One conversion at a time**, whatever arrives. Users take turns, one file each. At most 20 uploads can be in progress, 8 for each user;
  beyond that the answer is `too_many_attempts`. The page should send its files one after the other.

### What is served

Nothing of the original file is kept: pixels are decoded and encoded again. So metadata, location and
anything hidden after the image disappear. The image is turned as its EXIF data says, and its colors become
sRGB with 8 bits. **Width and height are those after this**, and are the coordinates of the scene.

**Maps are JPEG**, quality 90 with full color resolution (4:4:4). Measured on a generated map of 6600 × 4000
pixels, with textures, a grid and red lines 2 pixels wide. PSNR is the distance from the original, in dB:

| Format                   | Time   | Memory added | Size    | PSNR | PSNR of the red lines |
| ------------------------ | ------ | ------------ | ------- | ---- | --------------------- |
| **JPEG 90, 4:4:4**       | 0.2 s  | 20 MB        | 4.3 MB  | 44   | 32                    |
| JPEG 90, 4:2:0           | 0.3 s  | 160 MB       | 3.4 MB  | 39   | 16                    |
| WebP 90                  | 2.5 s  | 140 MB       | 1.4 MB  | 39   | 16                    |
| WebP 90, smart subsample | 5.8 s  | 400 MB       | 1.5 MB  | 39   | 18                    |
| WebP lossless            | 23.5 s | 720 MB       | 15.7 MB | -    | -                     |
| PNG                      | 1.4 s  | 20 MB        | 22.7 MB | -    | -                     |

WebP always halves the resolution of colors, which spoils thin colored lines, and its side stops at 16,383
pixels. The JPEG is written without optimizing its tables: it is 5% larger, but optimizing them
would keep the whole image in memory (310 MB). A map that would still take more than 50 MB, such as pure noise, is made again with quality 60 and
4:2:0. The transparent parts of a map take the background color of the interface.

**Token images are WebP**, quality 90, with transparency, and at most 512 pixels on the longer side: the size
of the picture that the map view makes (note 0011).

**No smaller copy of the map.** The size of a texture does not matter, because the browser decodes the image in
normal memory and cuts it in tiles of 2048 pixels (note 0011). Chromium takes 0.16 s to decode the map above and
0.5 s for one of 12500 × 8000. A device without enough memory for the decoded image, 106 MB for the first, would
need a smaller copy; none has been seen yet.

### Storage

Files are in `images` in the data folder. The name is the id of the image, a UUID made by the server. A
file being written has an extension. The table `images` has the record, with the name that the
file had: one line of at most 255 characters, without folders or invisible characters, used only as a label.

- **Saving:** the file is written, synced and renamed, then the record is saved. **Deleting:** first the record,
  then the file. If a file cannot be removed the answer is still a success, and the cleaning tries again. So a crash at any point leaves at most a file without a record, never the opposite.
- **Unused images.** When the server starts and every hour, it marks the images whose id is written nowhere
  in their campaign, and deletes those marked for 24 hours. So an upload can wait to be used, and an undo can
  bring an image back. Looking for the id in the text, and not in a list of fields as note 0012 foresaw, also
  works for damaged entities and for fields added later.
- **Files without a record** go after 24 hours, and those still being received or written after one: no upload
  takes so long, even on another server using the same folder. Images that are older than the database stay: they belong to
  another one, which may come back from a backup.
- **Backups** work as in note 0009, because everything is in the same folder.

### Access

`GET /api/campaigns/:id/images/:itemId` needs the session of the owner. Anything else, such as the image of someone
else or a file that is missing, has the same answer as an image that does not exist.

**The players' screen** has its own route, with the cookie of its link (note 0019). It uses
`findPlayersImage(database, ref, view, id)`, which finds an image only if `playersFileIds` names it in the
view shown now, then `imageAnswer`, like the route above. While the screen is
frozen, the view to give is the last one before.

**Cache.** `private, no-cache` with an `ETag`: the browser keeps the image but must ask again before each use.
The access is checked first, and only then the answer can be "not changed". So an image is not shown after
the access has ended. What a browser has already received cannot be taken back: it can remain in its folder on
the disk, and the page must hide it by itself.

**Headers.** The type comes from the record, never from the client, with `nosniff` and a policy that lets an
image opened as a page do nothing.

**Commands.** `findImage(database, ref, id)` is what `applyCommand` needs. There must be no wait between it and
`saveChanges`, or the image could be deleted as unused in the meantime.

## Memory

On Node 22, x64. The server alone takes 87 MB.

| Upload                                                                      | Time         | Highest memory |
| --------------------------------------------------------------------------- | ------------ | -------------- |
| PNG of 6600 × 4000                                                          | 0.3 s        | 132 MB         |
| The same as a progressive JPEG                                              | 0.5 s        | 316 MB         |
| Four of the PNG together                                                    | 0.9 s in all | 220 MB         |
| Four of the progressive JPEG together                                       | 1.9 s in all | 381 MB         |
| Progressive JPEG of 50 megapixels, to be turned                             | 1.7 s        | 579 MB         |
| Progressive JPEG of 50 megapixels with 100 scans                            | 1.0 s        | 428 MB         |
| Interlaced PNG of 50 megapixels with transparency and 16 bits, to be turned | 3.9 s        | 795 MB         |

Progressive and interlaced files, WebP and photos to be turned must be in memory as a whole. Lowering `megapixels`
lowers the last number. The server answers other requests in the meantime.

## Consequences

- On x64, sharp needs a processor with SSE4.2, which all those sold since about 2011 have.
- A defect of libvips could stop the whole server, because it runs in the same process. Its updates
  matter for security: they arrive only by changing the version of sharp.
- Node closes a request that takes more than 5 minutes: 50 MB need at least 1.4 Mbit/s. Behind a proxy, its
  own limit on the body must be at least 50 MB. For nginx it is `client_max_body_size`, 1 MB by default.
- The GM should keep the original of a map: the server does not.
- An illustration for the curtain will need its own kind, or the one of maps.
- A new table with data of a campaign must be added to `REFERRING` in `storage/images.ts` if it can refer to
  images.
