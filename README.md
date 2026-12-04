# 3D Tag Designer - try it at: [3dtag.app](https://3dtag.app/)

Design a 3D printable tag in the browser: pick a shape, type the text, preview
it in 3D, and download it as 3MF (two colours) or STL. Everything runs client-side; there is no backend.

![3D Tag Designer demo](docs/demo.gif)

## Run it

```bash
npm install
npm run dev        # local dev server
npm test           # unit tests (geometry, shapes, model, fonts, 3MF and STL export)
npm run build      # type-check and build to dist/
```

Requires Node 20.19 or newer.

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
  model/text.ts       text syntax ("|", "//"), batch lists, file names
  model/build.ts      LabelSpec + font -> printable solids
  shapes/             the shape library and its registry
  geometry/           2D polygon tools, layout, boolean operations, solid building
  fonts/              font catalogue, loader, glyph outline parser
  export/             3MF and STL writers, downloads
  state/              app state (zustand) and the preview hook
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

## Adding AI features

A tag is fully described by a `LabelSpec` (see `src/model/spec.ts`), which is
plain JSON. That is the integration point: have the model return a `LabelSpec`
(or part of one), then call `useStore.getState().loadSpec(result)`.
`loadSpec` runs the input through `sanitizeSpec`, which clamps numbers to their
limits and replaces unknown shapes, fonts and options with defaults, so
malformed output cannot break the app.

Calls to a model need an API key, which must not ship in browser code. Put the
call behind a small server endpoint when you add it.

## Adding a font

Add its id and source URL to `scripts/fetch-fonts.mjs`, run `npm run fonts`,
and list it in `src/fonts/catalog.ts`.
