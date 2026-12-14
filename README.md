# 3D Tag Designer - try it at: [3dtag.app](https://3dtag.app/)

Design a 3D printable tag in the browser: pick a shape, type the text, preview
it in 3D, and download it as 3MF (two colours) or STL. A design can be saved to
a file and opened again later. Built as it comes, everything runs client-side
and there is no backend; see [Static and connected modes](#static-and-connected-modes).

![3D Tag Designer demo](docs/demo.gif)

## Run it

```bash
npm install
npm run dev        # local dev server
npm test           # unit tests (geometry, shapes, model, fonts, 3MF and STL export)
npm run build      # type-check and build to dist/
```

Requires Node 20.19 or newer.

## Static and connected modes

The mode is decided when the app is built.

- **Static** is the default. With no `VITE_API_URL`, the app runs entirely in
  the browser: it talks to no backend, and nothing that would need one is
  shown or downloaded. Every editing, preview, design file and export feature
  works.
- **Connected** is a build with `VITE_API_URL`, `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_PUBLISHABLE_KEY` set. It enables saving designs, sharing them
  by link (`?d=<id>`), signing in with Google or email and password, and the
  "AI Generated" tab. Everything that works in static mode keeps working if the
  backend cannot be reached.

  For signed-in users, your email address (and Google display name, if used)
  and your saved designs are stored in the US. You can delete your account and
  everything in it at any time from the account menu.

`src/backend/mode.ts` is the one place that says which mode a build is in.
Code that talks to the backend or Supabase is loaded on demand only in
connected builds, so static builds do not include it. See
[`.env.example`](.env.example) for the settings.

## Design files

"Export file" in the footer downloads the current design as a `.json` file, and
"Import file" loads one back in place of the current design. Both happen in the
browser, with no network. A design file holds one tag: its settings, the two
colours picked for it and, when its shape is a custom one, the artwork that
shape is made from, so the file is complete on its own. A batch list is not
saved in it.

A file is treated as untrusted when it is opened. Its settings go through
`sanitizeSpec`, its artwork through `checkArtwork`, and a file that is not a
design file, is over 1 MB, or needs a newer version of the app is refused with
a message and the current design is left alone. See `src/model/document.ts`.

## Renaming the product

The name, short name, tagline and description live in
[`brand.config.json`](brand.config.json). The page title, header and STL file
header all read from it. Saved settings are stored under a fixed key, so a
rename does not wipe anyone's work.

## How it is put together

```
brand.config.json     product name and copy
public/fonts/         typeface files (see the README there)
src/
  model/spec.ts       LabelSpec: the JSON description of one tag, its limits, and sanitizeSpec
  model/document.ts   design documents: a tag, its colours and any custom artwork, as one JSON file
  model/text.ts       text syntax ("|", "//"), batch lists, file names
  model/build.ts      LabelSpec + font -> printable solids
  shapes/             the shape library and its registry
  geometry/           2D polygon tools, layout, boolean operations, solid building
  fonts/              font catalogue, loader, glyph outline parser
  export/             3MF and STL writers, downloads
  state/              app state (zustand) and the preview hook
  backend/            which mode the build is in; code that talks to a backend belongs here
  viewer/             three.js preview
  ui/                 panels and controls
tests/                vitest suites
```

The model code (`model/`, `shapes/`, `geometry/`, `fonts/typeface.ts`,
`export/stl.ts`) has no dependency on React or the DOM, so it also runs in
Node, in a worker, or on a server.

### What the builder guarantees

Every exported solid is closed and consistently wound. The tests check this for
all shapes in all three text styles, and for every bundled font. Two details
make that work:

- Glyphs are merged with the non-zero winding rule before extrusion, because
  many fonts draw letters from overlapping strokes.
- Engraved and inlaid plates are built as one mesh with pockets, not as
  stacked slabs.

### Export formats

- **3MF (the default)** keeps the plate and the text as two parts of one
  object, each with its colour from the pickers on the preview. Colours are
  written as a Materials-extension colour group, because that is the form
  Bambu Studio reads (checked against 2.6); the core format's base materials
  are ignored there. See `src/export/threemf.ts`.
- **STL** is a single mesh with no colour. Inlaid text goes out as a text STL
  with two named solids (`plate`, `text`); everything else is binary STL.

## Adding a shape

1. Add a `ShapeDefinition` to one of the files in `src/shapes/library/` (or a
   new file). Only `outline(params)` has to do real work: return a closed
   polygon in millimetres, centred on the origin.
2. List it in `src/shapes/registry.ts`.

The picker icon, sliders, hole placement, border and text area all follow from
the definition. Text goes in the largest text-shaped rectangle that fits; give
the shape a `textArea` function to override that. For compound outlines, see
the cloud and bone in `symbols.ts`, which are unions of circles and boxes.
`tests/shapes.test.ts` and `tests/model.test.ts` pick up new shapes
automatically.

### Shapes drawn around the text

Most shapes have a fixed outline that text is fitted into. A shape can instead
take its outline from the text by providing a `wrap` function: the text is set
at exactly the requested size, and `wrap` receives the letter outlines and
returns the plate to cut around them. "Text outline"
(`src/shapes/library/contour.ts`) works this way: it follows the lettering at
a set distance, fills everything inside, and hangs a loop off the side when a
mounting hole is wanted. `hugOutline` in `src/geometry/boolean.ts` does the
outlining and always returns a single piece.

### Shapes with artwork

A shape can carry its own decoration, raised (or inlaid, or engraved) together
with the text and in the same colour. These are drawn as SVG files, one per
design, in `src/shapes/artwork/`. The Christmas sweater is the first.

To add one:

1. Draw the artwork and save it as plain SVG. Everything in the file becomes
   artwork, whether filled or stroked. Keep lines about 1 mm or wider at the
   size it will be printed.
2. Add a rectangle with `id="text"` where the name should go. It is not drawn.
3. Wrap the file with `artworkShape` in `src/shapes/library/artwork.ts` and
   list the result in `src/shapes/registry.ts`.

The plate is worked out from the artwork: it follows the outer edge at a small
margin, with everything inside filled. To draw the plate yourself instead, add
a closed shape with `id="plate"`.

The SVG reader (`src/shapes/svg.ts`) understands paths, rectangles, circles,
ellipses, lines, polylines, polygons and groups, with `transform`, `fill`,
`stroke` and `stroke-width`. It does not handle `<use>`, `<text>`, clipping,
gradients or style sheets, so convert text and strokes with dashes to plain
paths before saving.

### Custom shapes

A shape can also be added while the app is running, from artwork that arrives
from outside it. Today that is the artwork inside a design file. Such a shape
has an id starting with `art:`, is listed under "My shapes" in the picker, and
otherwise behaves like the artwork shapes above. `registerArtwork` in
`src/shapes/registry.ts` adds one.

- The artwork is checked before it becomes a shape (`checkArtwork` in
  `src/shapes/artwork.ts`): at most 200 KB, something to draw, a plate that can
  be cut around it, and no more than 50,000 points.
- It is never put into the page as markup. Icons and previews are drawn from
  the outlines the app works out, so a script or a link in the file does nothing.
- The browser keeps the last 20 artworks used, up to 2 MB
  (`src/shapes/custom.ts`), so a design that uses one is still there after a
  reload. If the artwork is gone, the design opens with the default shape and
  says so.

## AI shape generation

In connected builds (`VITE_API_URL` configured), the **AI Generated** tab turns
a short description (3 to 300 characters) into a custom artwork shape via the
backend. A style (Bold, Line art or Detailed) and a "Leave room for text"
switch are sent with the description. Generated shapes are validated on both client and server, previewed
purely from computed outlines (raw SVG markup is never inserted into the page),
and can be kept across sessions or exported in a design file.

A tag's full settings remain a plain JSON `LabelSpec` (`src/model/spec.ts`)
passed through `sanitizeSpec`, so static builds continue to work entirely in
the browser with no AI tab and no backend code downloaded.

## Adding a font

Add its id and source URL to `scripts/fetch-fonts.mjs`, run `npm run fonts`,
and list it in `src/fonts/catalog.ts`.
