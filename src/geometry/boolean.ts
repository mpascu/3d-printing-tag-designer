import { difference, EndType, FillRule, inflatePaths, intersect, JoinType, union } from 'clipper2-ts';
import { clean, pointInPolygon, signedArea, type Polygon, type Region } from './polygon';

// The clipping library works on whole numbers; 1 unit = 0.1 micron.
const SCALE = 1e4;

const toGrid = (rings: Polygon[]) => rings.map((ring) => ring.map((p) => ({ x: Math.round(p.x * SCALE), y: Math.round(p.y * SCALE) })));
const fromGrid = (ring: { x: number; y: number }[]): Polygon => clean(ring.map((p) => ({ x: p.x / SCALE, y: p.y / SCALE })));

/**
 * Merges raw contours into clean, non-overlapping regions using the non-zero
 * winding rule, which is how fonts define their glyphs. Many fonts draw a
 * letter as several overlapping strokes; this fuses them and resolves
 * self-crossings so the result can be extruded into a closed solid.
 */
export function unionRegions(contours: Polygon[], evenOdd = false): Region[] {
  return toRegions(union(toGrid(contours), evenOdd ? FillRule.EvenOdd : FillRule.NonZero));
}

/**
 * Merges contours, then pulls every edge of the result inward by `distance`,
 * keeping corners square. Parts that only touched at a point come apart.
 */
export function shrinkRegions(contours: Polygon[], distance: number): Region[] {
  const merged = union(toGrid(contours), FillRule.NonZero);
  return toRegions(inflatePaths(merged, -distance * SCALE, JoinType.Miter, EndType.Polygon, 4));
}

/** Groups clipper output (outer rings counter-clockwise, holes clockwise) into regions. */
function toRegions(paths: { x: number; y: number }[][]): Region[] {
  const rings = paths.map(fromGrid).filter((ring) => ring.length >= 3);
  const regions: Region[] = rings
    .filter((ring) => signedArea(ring) > 0)
    .sort((a, b) => signedArea(a) - signedArea(b))
    .map((outer) => ({ outer, holes: [] }));
  for (const hole of rings.filter((ring) => signedArea(ring) < 0)) {
    // Regions are sorted smallest first, so the first hit is the direct parent.
    regions.find((region) => pointInPolygon(hole[0], region.outer))?.holes.push(hole);
  }
  return regions;
}

/** The parts of `subject` (merged by the non-zero rule) that fall inside `clip`. */
export function clipRegions(subject: Polygon[], clip: Polygon[]): Region[] {
  const merged = union(toGrid(subject), FillRule.NonZero);
  return toRegions(intersect(merged, union(toGrid(clip), FillRule.NonZero), FillRule.NonZero));
}

/**
 * Joins `extra` onto `outline` and returns the single outer edge of the
 * result, with any enclosed gaps filled. Null when the two do not touch.
 */
export function fuseOutline(outline: Polygon, extra: Polygon): Polygon | null {
  const ccw = (ring: Polygon) => (signedArea(ring) > 0 ? ring : [...ring].reverse());
  const outers = union(toGrid([ccw(outline), ccw(extra)]), FillRule.NonZero)
    .map(fromGrid)
    .filter((ring) => ring.length >= 3 && signedArea(ring) > 0);
  return outers.length === 1 ? outers[0] : null;
}

/** `subject` (merged by the non-zero rule) with everything inside `cut` removed. */
export function subtractRegions(subject: Polygon[], cut: Polygon[]): Region[] {
  const ccw = (ring: Polygon) => (signedArea(ring) > 0 ? ring : [...ring].reverse());
  return toRegions(difference(union(toGrid(subject), FillRule.NonZero), toGrid(cut.map(ccw)), FillRule.NonZero));
}

/**
 * Thickens centre-lines into solid shapes `width` wide, with round joins and
 * round ends. A closed line becomes a ring. The pieces may overlap; pass them
 * through `unionRegions` or `clipRegions` to merge them.
 */
export function strokePaths(lines: { points: Polygon; closed: boolean }[], width: number): Polygon[] {
  if (width <= 0) return [];
  const ARC = 0.01 * SCALE;
  const grow = (closed: boolean) =>
    inflatePaths(
      toGrid(lines.filter((line) => line.closed === closed && line.points.length >= 2).map((line) => line.points)),
      (width / 2) * SCALE,
      JoinType.Round,
      closed ? EndType.Joined : EndType.Round,
      2,
      ARC,
    );
  return [...grow(true), ...grow(false)].map(fromGrid).filter((ring) => ring.length >= 3);
}

/**
 * Moves every edge of a polygon inward by `distance`, keeping corners sharp.
 * Parts narrower than twice the distance disappear; if the shape splits, the
 * largest piece is returned. Null when nothing is left.
 */
export function insetPolygon(poly: Polygon, distance: number): Polygon | null {
  if (distance <= 0) return poly;
  const pieces = inflatePaths(toGrid([poly]), -distance * SCALE, JoinType.Miter, EndType.Polygon, 3)
    .map(fromGrid)
    .filter((ring) => ring.length >= 3 && signedArea(ring) > 0)
    .sort((a, b) => signedArea(b) - signedArea(a));
  return pieces[0] ?? null;
}

/**
 * All interior regions at least `distance` away from every edge of `poly`.
 * Unlike `insetPolygon`, this keeps every disconnected lobe (for example, the
 * horns of a crescent or arms of a star) and rounds reflex corners so every
 * point inside stays strictly at least `distance` from the boundary.
 */
export function insetRegions(poly: Polygon, distance: number): Polygon[] {
  if (distance <= 0) return [poly];
  const ARC = 0.05 * SCALE;
  return inflatePaths(toGrid([poly]), -distance * SCALE, JoinType.Round, EndType.Polygon, 2, ARC)
    .map(fromGrid)
    .filter((ring) => ring.length >= 3 && signedArea(ring) > 0);
}

/**
 * One outline that hugs a group of shapes at a set distance, like a sticker
 * cut around lettering. The result is always a single piece with no holes.
 *
 * `smoothing` fills crevices narrower than about twice its value, which
 * rounds off the gaps between letters. If the shapes are too far apart to
 * join at that setting, it is raised just enough to connect them.
 * `extras` are added as they are (not grown), for parts such as a hanging loop.
 */
export function hugOutline(shapes: Polygon[], distance: number, smoothing = 0, extras: Polygon[] = []): Polygon | null {
  if (shapes.length === 0) return null;
  const ARC = 0.01 * SCALE; // how closely round corners follow a true arc
  const grow = (paths: ReturnType<typeof toGrid>, by: number) => inflatePaths(paths, by * SCALE, JoinType.Round, EndType.Polygon, 2, ARC);
  const positive = (paths: ReturnType<typeof toGrid>) => paths.filter((path) => signedArea(path) > 0);
  const base = toGrid(shapes.map((ring) => (signedArea(ring) > 0 ? ring : [...ring].reverse())));
  const added = toGrid(extras.map((ring) => (signedArea(ring) > 0 ? ring : [...ring].reverse())));

  let fill = Math.max(0, smoothing);
  let pieces: Polygon[] = [];
  for (let attempt = 0; attempt < 10; attempt++) {
    // Grow past the target, drop enclosed gaps, then shrink back: crevices close up.
    let grown = grow(base, distance + fill);
    if (added.length) grown = union(grown, fill > 0 ? grow(added, fill) : added, FillRule.NonZero);
    const solid = positive(grown);
    pieces = (fill > 0 ? grow(solid, -fill) : solid)
      .map(fromGrid)
      .filter((ring) => ring.length >= 3 && signedArea(ring) > 0)
      .sort((a, b) => signedArea(b) - signedArea(a));
    if (pieces.length <= 1) break;
    fill = Math.max(1, fill * 2);
  }
  return pieces[0] ?? null;
}
