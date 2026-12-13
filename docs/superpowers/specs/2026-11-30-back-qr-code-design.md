# QR code on the back of the tag

## Intent

When "3dtag.app on back" is ticked, the underside of the tag carries a scannable
QR code for `https://3dtag.app`, stacked above the existing "3dtag.app" text, so
anyone holding a printed tag can reach the site. The QR generator takes any
string, because a later feature will let users put their own QR (possibly on the
front) on a tag.

## Goals

- QR for `https://3dtag.app` above the back text, inlaid flush like the text is today.
- A generic "text in, printable regions out" QR function with no knowledge of the back watermark.
- Watertight bodies in preview, STL and 3MF, with no changes to the exporters.

## Non-goals

- No UI for user-entered QR content, and no front QR, in this change.
- No new checkbox or spec field: the existing `backWatermark` flag drives it.
- No colour-aware inversion. The QR is dark where the text colour is.

## Anti-goals

- A QR that is present but too small to print or scan. Below the minimum module
  size it is left off, never shrunk.

## Approaches

1. **`qrcode-generator` library (chosen).** Zero dependencies, a few kB, all QR
   versions and error-correction levels. Needed once users type arbitrary text.
2. Own encoder: about 400 lines of Reed-Solomon and masking to own, no user benefit.
3. Hard-coded 21x21 grid for the one URL: rules out user-entered text.

Marc picked 1.

## Design

### `src/geometry/qr.ts` (new, generic)

- `qrMatrix(text: string): boolean[][]` wraps the library. Error correction M,
  smallest version that fits, library picks the mode. Row 0 is the top row.
- `qrRegions(text, square: { cx, cy, size }): Region[]` maps dark modules to
  squares filling `size` (the square is the code itself, without quiet zone),
  unions them with `unionRegions`, then insets the result by `QR_CORNER_GAP`
  (0.03 mm) so modules touching only at a corner do not share an edge. Regions
  are oriented like letter regions (outer CCW, holes CW).
- `qrModuleCount(text)` (or returned alongside) so callers can check module size.

### Back placement (`src/model/build.ts`)

`placeBackWatermark` becomes a stacked layout in the same area it uses now
(`frame.area`, else the largest inscribed rectangle; the inscribed-rectangle
aspect hint is relaxed so tall space is found):

- Content: `BACK_QR_TEXT = 'HTTPS://3DTAG.APP'` (upper case keeps it in
  alphanumeric mode: 21x21 at level M; scanners open it as a normal link).
- Text line keeps its current rules (Poppins, cap height up to 6 mm) and sits
  at the bottom of the area; the QR sits above it with a 1.5 mm gap, both
  centred horizontally.
- QR side = the remaining height or the area width, whichever is smaller, less
  a quiet margin of 2 modules each side, capped at 30 mm.
- Minimum module size 0.8 mm. If the QR would be smaller, it is left off, the
  text is laid out alone exactly as today, and the model gets the warning:
  "This tag is too small for the QR code on the back, so only the text was added."
- Text and QR regions are both mirrored in X (as the text is now) so they read
  correctly when the tag is flipped, and are returned as one list of back
  regions. Everything downstream (pocket depth 0.4 mm, text-colour body,
  too-thin warning, `separateText`) is unchanged.

The function returns `{ regions, warning? }` instead of a bare region list.

### Unchanged

Spec, store, UI, exporters, viewer. The checkbox label stays "3dtag.app on back".

## Consequences Marc has accepted

- The default 60x20 mm rectangle is too short: it shows the warning and gets text only.
  A tag needs roughly 25 mm of height for both.
- Light text colour on a dark plate gives an inverted QR, which some scanners reject.

## Tests

- `tests/qr.test.ts`: `qrMatrix('HTTPS://3DTAG.APP')` is 21x21 with finder
  patterns in three corners; longer text yields a larger version; `qrRegions`
  stays inside the requested square and no two regions share a vertex.
- `tests/model.test.ts`: a tall rectangle with `backWatermark` has no warnings,
  closed bodies (`countOpenEdges` 0) in all three text modes, and more back
  geometry than text alone; the default rectangle gives exactly the QR warning
  and still has the text inlay; existing too-thin case still passes.

## Left to the builder

Exact helper signatures, how the stacked layout reuses `layoutLines`, and the
relaxed aspect value for the inscribed rectangle.
