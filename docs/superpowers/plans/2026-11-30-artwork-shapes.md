# Artwork Shapes and Outside Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add SVG-defined artwork shapes (first one: a Christmas sweater) and an outside hanging-loop option for the mounting hole.

**Architecture:** An SVG file per design is parsed by a small dependency-free reader into polygons; strokes become solids through clipper2. A shape built from an SVG exposes `artwork()` regions, a plate outline hugged around them, and a text area. The model builder merges artwork into the lettering so it shares the text body, mode and colour. Separately, `spec.hole.style = 'loop'` unions a ring onto any fixed outline.

**Tech Stack:** TypeScript, React, Vite (`?raw` imports), clipper2-ts, vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-artwork-shapes-design.md`

## Global Constraints

- **Do not commit.** The user asked for no commits; leave all changes in the working tree. There are unrelated uncommitted changes in `src/App.tsx`, `src/main.tsx`, `src/ui/*`, `package.json`; do not revert them.
- No new dependencies.
- Coordinates: millimetres, centred on origin, +y up (SVG y is flipped on import).
- UI copy is plain English, sentence case, matching the existing panels.
- Verify with `npm test` and `npm run typecheck`.

## Review Focus

1. Saved designs from before this change have no `hole.style`: they must load as `inside`.
2. Loop on a shape whose top is a point or concave (star, heart, crescent): the ring must fuse to the plate, and the outline must stay one simple polygon.
3. Sweater at minimum size: artwork must still build a closed solid (no crash), with a warning about thin lines.
4. Empty name on an artwork shape: artwork still shows and exports.
5. Inlay / engraved mode with artwork on a thin plate: builds without throwing.

Each is pinned by a test in the task named below.

---

### Task 1: SVG reader and stroke-to-solid

**Files:**
- Create: `src/shapes/svg.ts`
- Modify: `src/geometry/boolean.ts` (add `strokeRegions`, `clipRegions`)
- Test: `tests/svg.test.ts`

**Interfaces — Produces:**

```ts
// src/shapes/svg.ts
export interface SvgItem {
  id: string | null;
  /** Sub-paths in SVG user units, y down, transforms applied. */
  paths: { points: Pt[]; closed: boolean }[];
  fill: boolean;          // false when fill="none"
  strokeWidth: number;    // 0 when no stroke; already scaled by transforms
}
export interface SvgDoc { viewBox: { x: number; y: number; w: number; h: number }; items: SvgItem[] }
export function parseSvg(source: string): SvgDoc;

// src/geometry/boolean.ts
/** Open or closed centre-lines thickened to `width`, round joins and caps. */
export function strokePaths(lines: { points: Polygon; closed: boolean }[], width: number): Polygon[];
/** Regions of `subject` (non-zero union) that fall inside `clip`. */
export function clipRegions(subject: Polygon[], clip: Polygon[]): Region[];
```

Parser scope: elements `g`, `path`, `rect` (incl. `rx`), `circle`, `ellipse`, `line`, `polyline`, `polygon`; attributes `id`, `d`, `transform` (`translate`, `scale`, `rotate`, `matrix`, chained), `fill`, `stroke`, `stroke-width`, inherited through `g`. Path commands: all of `MmLlHhVvCcSsQqTtAaZz`. Curves flattened to ≤ 0.15 user units of deviation (fixed 16 segments per curve is acceptable). Tokenise tags with a regex; no `DOMParser` (tests run in node). Unknown elements are skipped. Default: `fill` on, no stroke.

- [ ] **Step 1: Write failing tests** in `tests/svg.test.ts`:
  - `parses a rect into one closed 4-point path` — `<rect x="1" y="2" width="3" height="4"/>` → bounds 1..4 × 2..6.
  - `applies nested transforms` — `<g transform="translate(10 0)"><circle cx="0" cy="0" r="1" transform="scale(2)"/></g>` → bounds x 8..12.
  - `inherits stroke from the group and scales its width` — `<g stroke="#000" stroke-width="1" fill="none" transform="scale(2)"><line x1="0" y1="0" x2="5" y2="0"/></g>` → `fill === false`, `strokeWidth === 2`, one open path.
  - `handles relative, smooth and arc commands` — `d="M0 0 h10 a5 5 0 0 1 0 10 h-10 z"` → closed, bounds 0..15 × 0..10 (±0.05).
  - `reads the viewBox and ids`.
  - `strokePaths gives a line its width` — line (0,0)→(10,0), width 2 → union bounds −1..11 × −1..1 (±0.05).
  - `clipRegions drops what falls outside`.
- [ ] **Step 2:** `npx vitest run tests/svg.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `parseSvg`, `strokePaths` (`inflatePaths` with `JoinType.Round`, `EndType.Round` for open and `EndType.Joined` for closed lines), `clipRegions` (`intersect` then the same ring→region grouping `unionRegions` uses; extract that grouping into a shared helper).
- [ ] **Step 4:** `npx vitest run tests/svg.test.ts` → PASS.

### Task 2: Outside hanging loop

**Files:**
- Modify: `src/model/spec.ts`, `src/model/build.ts` (`fixedFrame`, `wrappedFrame` untouched), `src/geometry/boolean.ts`, `src/ui/panels.tsx`, `src/shapes/types.ts`, `src/state/store.ts`
- Test: `tests/model.test.ts`

**Interfaces — Produces:**
- `LabelSpec['hole']` gains `style: HoleStyle`; `export type HoleStyle = 'inside' | 'loop'`. Default `'inside'`; `sanitizeSpec` maps anything else to `'inside'`.
- `ShapeDefinition.defaultHole?: { enabled: boolean; style: HoleStyle }` — applied by `setShape` the first time a shape is selected (no entry in `shapeMemory`).
- `export function addLoop(outline: Polygon, anchor: HoleAnchor, holeR: number, rim: number): { outline: Polygon; hole: Pt } | null` in `src/geometry/boolean.ts`.

Loop geometry: ring radius `R = holeR + rim` with `rim = HOLE_EDGE_GAP + (border ? border.width : 0)`. Centre from `findLoopCentre([outline], anchor, holeR + 0.5)` so the hole clears the plate edge by 0.5 mm and the ring overlaps the plate. Outline = largest positive ring of `union(outline, circle)`; return null if the union is more than one piece. In `fixedFrame`, when `style === 'loop'`: add the loop first, then re-centre outline and hole on the origin (as `wrappedFrame` does), then inset for the border. The text area keeps no hole keep-out. Shapes with `wrap` ignore `style` (they always loop). Frame cache key already includes `spec.hole`.

UI: inside the existing hole sub-controls, above "Hole diameter", add `Segmented` "Hole style" with options `Inside the tag` / `Loop outside`. Hidden for shapes with `wrap`.

- [ ] **Step 1: Write failing tests** in `tests/model.test.ts`:
  - `a loop makes the tag taller and keeps the hole outside the original outline` — rectangle, hole top, style loop: `model.size.y` > same spec with `inside`; `frameOf(spec).hole` is not inside the plain rectangle outline shifted by the frame's re-centring (simpler: hole.y + r > rectangle height / 2 − (size.y − height) / 2 … assert `frame.outline` bounds height > rectangle height + hole diameter).
  - `loop outlines stay simple and centred for every shape and anchor` — for each shape without `wrap`, each of its anchors: `isSimple(frame.outline)`, `|bounds.cx|,|cy| < 0.01`, `frame.hole` non-null, `pointInPolygon(hole, outline)` and `distanceToBoundary(hole, outline) >= r + 1`. (Review Focus 2)
  - `sanitizeSpec defaults a missing hole style to inside` (Review Focus 1).
- [ ] **Step 2:** `npx vitest run tests/model.test.ts` → FAIL.
- [ ] **Step 3:** Implement spec field, `addLoop`, `fixedFrame` branch, `defaultHole` in `setShape`, UI control.
- [ ] **Step 4:** `npm test && npm run typecheck` → PASS.

### Task 3: Artwork shapes in the builder

**Files:**
- Create: `src/shapes/artwork.ts`
- Modify: `src/shapes/types.ts`, `src/model/build.ts`, `src/ui/panels.tsx` (picker group label, if groups are labelled)
- Test: `tests/artwork.test.ts`

**Interfaces — Consumes:** `parseSvg`, `strokePaths`, `clipRegions`, `unionRegions`, `hugOutline`.

**Interfaces — Produces:**

```ts
// src/shapes/types.ts — additions to ShapeDefinition
group: 'basic' | 'geometric' | 'symbols' | 'artwork';
/** Decoration raised with the text, in the same coordinates as `outline`. */
artwork?(params: Record<string, number>): { regions: Region[]; thinnest: number };

// src/shapes/artwork.ts
export interface ArtworkOptions {
  id: string; name: string; hint?: string;
  svg: string;                 // raw SVG source
  size: { min: number; max: number; default: number }; // plate width, mm
  margin?: number;             // plate beyond the artwork, in SVG units; default 1
  holeAnchors: HoleAnchor[];
  defaultHole?: ShapeDefinition['defaultHole'];
}
export function artworkShape(options: ArtworkOptions): ShapeDefinition;
```

SVG conventions: an element with `id="text"` (a rect) marks the name area and is not drawn; an optional `id="plate"` closed path overrides the computed contour and is not drawn; everything else is artwork. Unit geometry (parsed once, cached): fills → closed paths; strokes → `strokePaths`; all merged with `unionRegions`. Plate = `plate` path if present, else `hugOutline(all artwork outer rings, margin, 0)`. Artwork is clipped to the plate inset by 0.25 units. Then y is flipped, everything is translated so the plate's bounds centre is the origin, and scaled by `size / plateWidth`. `thinnest` = smallest stroke width × scale (Infinity when there are no strokes). `textArea` returns the scaled `text` rect; `border: false`; one param `size` labelled "Width".

Builder (`buildLabel`): when `def.artwork` exists, compute it, translate by the same shift a loop applied to the outline (expose the shift on `Frame` as `shift: Pt`, `{0,0}` when none), and use `unionRegions` of artwork rings + letter rings as `letters`; it is used even when there is no text or font. Push the warning `Some lines in this design are under 0.8 mm at this size and may not print. Try a larger width.` when `thinnest < 0.8`.

- [ ] **Step 1: Write failing tests** in `tests/artwork.test.ts`, using an inline SVG (`viewBox 0 0 40 20`, a stroked closed rect outline width 1, one filled circle, `rect id="text"`):
  - `the plate hugs the artwork with holes filled` — outline simple, CCW, width equals `size` (±0.01), centred.
  - `artwork stays inside the plate` — every region point inside or within 1e-3 of outline.
  - `the text area is the marked rectangle, scaled and flipped`.
  - `artwork is built into the text body even with no text` — `buildLabel` with `text.content = ''` → a `text` body with triangles. (Review Focus 4)
  - `inlay and engraved build on a 0.6 mm plate without warnings about solids` (Review Focus 5).
  - `thin strokes raise a warning` — size at which stroke < 0.8 mm → warning text above.
- [ ] **Step 2:** `npx vitest run tests/artwork.test.ts` → FAIL.
- [ ] **Step 3:** Implement `artworkShape`, type additions, builder merge, picker group label "Artwork".
- [ ] **Step 4:** `npm test && npm run typecheck` → PASS.

### Task 4: The sweater

**Files:**
- Create: `src/shapes/artwork/sweater.svg`, `src/shapes/library/artwork.ts`
- Modify: `src/shapes/registry.ts` (append `sweater` last)
- Test: `tests/shapes.test.ts` (existing per-shape tests cover it), `tests/artwork.test.ts`

**Interfaces — Consumes:** `artworkShape`.

`src/shapes/library/artwork.ts`:
```ts
import sweaterSvg from '../artwork/sweater.svg?raw';
export const sweater = artworkShape({ id: 'sweater', name: 'Christmas sweater', svg: sweaterSvg,
  hint: 'A knitted jumper with your name on the chest.',
  size: { min: 60, max: 150, default: 100 }, holeAnchors: ['top'],
  defaultHole: { enabled: true, style: 'loop' } });
```

Artwork, drawn fresh on a `0 0 100 96` viewBox (≈1 unit = 1 mm at default size), all strokes ≥ 1.1 units, round caps:
- silhouette edge line: turtleneck, two sleeves angled ~25° down-out, body, rounded cuffs and hem; stroked 1.4
- collar: two curved bands with ~9 fanned ribs between
- yoke: scalloped curved band across shoulders into the sleeves; two facing reindeer and one rosette above it
- chest: clear band for the name, `rect id="text"` about 40 × 15 units
- under the name: scalloped band; four rosettes; hem line with ~11 vertical ribs
- each sleeve (mirror with `transform="translate(100 0) scale(-1 1)"`): reindeer, band, row of four hearts, scalloped band, two rosettes, cuff band with ribs
- reindeer, rosette, heart defined once as path data and repeated via `g transform` (no `<use>`; the reader does not support it)

- [ ] **Step 1: Add tests** to `tests/artwork.test.ts`:
  - `the sweater has room for a name` — default spec with shape sweater, text `Juan`: no warnings, `textSize >= 6`.
  - `the sweater builds at its smallest size` — size 60: builds, `text` body present, thin-line warning present. (Review Focus 3)
  - `the sweater has at least 25 separate artwork pieces` (guards against artwork being clipped away or fused into a blob).
- [ ] **Step 2:** Run → FAIL (shape missing).
- [ ] **Step 3:** Draw the SVG, add the library file and registry entry.
- [ ] **Step 4:** `npm test && npm run typecheck && npm run build` → PASS.
- [ ] **Step 5:** Render a top-down picture of plate + artwork regions (script in the scratchpad writing an SVG/PNG from `frameOf` and `artwork()`), compare with the reference picture, and adjust the artwork until it reads as the reference. Then run the app (`npm run dev`) and check the sweater with the loop in the 3D preview.
