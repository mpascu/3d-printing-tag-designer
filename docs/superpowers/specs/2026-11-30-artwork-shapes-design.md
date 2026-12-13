# Artwork shapes (Christmas sweater) and outside hanging loop

## Intent
Add a Christmas-sweater tag like the reference picture: a decorated sweater
with a name on the chest, printed in two colours, hung from a ring. It is the
first of several "artwork" designs, each an artwork layer on top of a plate
that follows the artwork's contour.

## Goals
- A `sweater` shape with full knit artwork: edge line, ribbed collar, cuffs
  and hem, scalloped bands, reindeer, rosettes, hearts.
- Adding another artwork design later = one SVG file + one registry line.
- A "Hole style" option in the Mounting hole section: inside the tag (today)
  or a loop fused outside the edge. Works on every shape that takes a hole.

## Non-goals
- User-uploaded SVGs in the UI.
- Switchable patterns per design.
- Full SVG support (no gradients, clip paths, `<text>`, CSS).

## Approaches considered
1. **One SVG per design (chosen).** Artwork as filled/stroked paths plus a
   rectangle `id="text"` marking the name area. The app parses it, turns
   strokes into solids, and computes the plate by hugging the artwork.
   Chosen by the user: new designs need no code.
2. Drawn in code, as the example site does. Every design is a programming job.
3. Tracing a raster picture. Wobbly edges, unreliable thin lines.

## Design
- `src/shapes/artwork/*.svg`, imported with Vite `?raw`.
- `src/shapes/svg.ts`: a small reader for `path` (all commands), `rect`,
  `circle`, `ellipse`, `line`, `polyline`, `polygon`, `g`, with `transform`,
  `fill`, `stroke`, `stroke-width` attributes (inherited through groups).
  No DOM dependency, so it runs in tests.
- Strokes become solids through the clipping library (round joins and caps).
- `ShapeDefinition.artwork?(params)` returns the decoration regions, in the
  same coordinates as `outline`. The plate outline is the artwork hugged at a
  margin with holes filled (`hugOutline`).
- The builder merges artwork with the lettering, so it follows the text mode
  (raised / inlay / engraved) and exports as the existing `text` body.
- Text area comes from the SVG's `id="text"` rectangle.
- One `size` slider (width in mm) scales the design. A warning appears when
  the thinnest stroke falls under 0.8 mm.
- Border is off for artwork shapes.
- `spec.hole.style: 'inside' | 'loop'`, default `inside`. A loop is a ring
  unioned onto the outline at the chosen anchor, hole centred in it. The
  sweater offers only `top` and defaults to a loop when first selected.
- The sweater SVG is drawn fresh in the style of the reference picture.

## Left to the builder
Exact artwork coordinates, loop overlap distance, parser internals.
