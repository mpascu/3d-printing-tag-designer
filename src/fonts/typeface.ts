import type { Polygon, Pt } from '../geometry/polygon';

/** The typeface.json format: glyph outlines as a compact command string. */
export interface Typeface {
  glyphs: Record<string, { ha: number; o?: string }>;
  /** Font units per em. */
  resolution: number;
  familyName?: string;
}

const QUAD_STEPS = 6;
const CUBIC_STEPS = 10;
const parsed = new WeakMap<object, Polygon[]>();

/** A glyph's contours in font units. Curves are flattened to short lines. */
function glyphContours(glyph: { o?: string }): Polygon[] {
  const cached = parsed.get(glyph);
  if (cached) return cached;
  const contours: Polygon[] = [];
  let ring: Pt[] = [];
  const t = (glyph.o ?? '').split(' ');
  const num = (i: number) => Number(t[i]);
  for (let i = 0; i < t.length; ) {
    const cmd = t[i++];
    if (cmd === 'm') {
      if (ring.length >= 3) contours.push(ring);
      ring = [{ x: num(i), y: num(i + 1) }];
      i += 2;
    } else if (cmd === 'l') {
      ring.push({ x: num(i), y: num(i + 1) });
      i += 2;
    } else if (cmd === 'q') {
      // end point first, then the control point
      const from = ring[ring.length - 1];
      const end = { x: num(i), y: num(i + 1) };
      const c = { x: num(i + 2), y: num(i + 3) };
      i += 4;
      for (let s = 1; s <= QUAD_STEPS; s++) {
        const k = s / QUAD_STEPS;
        const u = 1 - k;
        ring.push({ x: u * u * from.x + 2 * u * k * c.x + k * k * end.x, y: u * u * from.y + 2 * u * k * c.y + k * k * end.y });
      }
    } else if (cmd === 'b') {
      // end point first, then the two control points
      const from = ring[ring.length - 1];
      const end = { x: num(i), y: num(i + 1) };
      const c1 = { x: num(i + 2), y: num(i + 3) };
      const c2 = { x: num(i + 4), y: num(i + 5) };
      i += 6;
      for (let s = 1; s <= CUBIC_STEPS; s++) {
        const k = s / CUBIC_STEPS;
        const u = 1 - k;
        ring.push({
          x: u * u * u * from.x + 3 * u * u * k * c1.x + 3 * u * k * k * c2.x + k * k * k * end.x,
          y: u * u * u * from.y + 3 * u * u * k * c1.y + 3 * u * k * k * c2.y + k * k * k * end.y,
        });
      }
    }
    // "z" (close) and anything unknown need no action: rings are closed implicitly.
  }
  if (ring.length >= 3) contours.push(ring);
  parsed.set(glyph, contours);
  return contours;
}

/**
 * Raw contours for one line of text, in mm, starting at x = 0 on the
 * baseline. Contours may overlap and wind either way; pass them through
 * `unionRegions` before building solids. Characters the font lacks fall back
 * to "?" and are skipped if that is missing too.
 */
export function textContours(face: Typeface, text: string, size: number): Polygon[] {
  const scale = size / face.resolution;
  const out: Polygon[] = [];
  let x = 0;
  for (const char of text) {
    const glyph = face.glyphs[char] ?? face.glyphs['?'];
    if (!glyph) continue;
    for (const contour of glyphContours(glyph)) {
      out.push(contour.map((p) => ({ x: p.x * scale + x, y: p.y * scale })));
    }
    x += glyph.ha * scale;
  }
  return out;
}

export function isTypeface(value: unknown): value is Typeface {
  const v = value as Typeface | null;
  return typeof v === 'object' && v !== null && typeof v.glyphs === 'object' && typeof v.resolution === 'number';
}
