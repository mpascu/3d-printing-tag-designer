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

/** Any kind of space. A font rarely has more than the plain one, and they all leave a gap the same way. */
const SPACE = /\s/u;
/** Characters with nothing to show: joiners, direction marks, variation selectors and the like. */
const INVISIBLE = /[\p{Cf}\uFE00-\uFE0F]/u;

type Glyph = Typeface['glyphs'][string];

/**
 * What stands for each character of a text, in order. A letter typed as a
 * base letter and a separate accent is first joined into the single accented
 * letter fonts hold. A space the font lacks is the plain space, and a
 * character that is invisible by nature is left out. Anything else the font
 * lacks is `missing`: it is drawn as "?", or not at all in a font without one.
 */
function* glyphsOf(face: Typeface, text: string): Generator<{ char: string; glyph: Glyph | undefined; missing: boolean }> {
  for (const char of text.normalize('NFC')) {
    const own = face.glyphs[char];
    if (own) yield { char, glyph: own, missing: false };
    else if (SPACE.test(char)) yield { char, glyph: face.glyphs[' '], missing: false };
    else if (!INVISIBLE.test(char)) yield { char, glyph: face.glyphs['?'], missing: true };
  }
}

/**
 * Raw contours for one line of text, in mm, starting at x = 0 on the
 * baseline. Contours may overlap and wind either way; pass them through
 * `unionRegions` before building solids. Characters the font lacks fall back
 * to "?" and are skipped if that is missing too; `missingGlyphs` says which.
 */
export function textContours(face: Typeface, text: string, size: number): Polygon[] {
  const scale = size / face.resolution;
  const out: Polygon[] = [];
  let x = 0;
  for (const { glyph } of glyphsOf(face, text)) {
    if (!glyph) continue;
    for (const contour of glyphContours(glyph)) {
      out.push(contour.map((p) => ({ x: p.x * scale + x, y: p.y * scale })));
    }
    x += glyph.ha * scale;
  }
  return out;
}

/** The characters of a text that the font cannot draw, each once, in the order they first appear. */
export function missingGlyphs(face: Typeface, text: string): string[] {
  const missing = new Set<string>();
  for (const { char, missing: lacking } of glyphsOf(face, text)) if (lacking) missing.add(char);
  return [...missing];
}

export function isTypeface(value: unknown): value is Typeface {
  const v = value as Typeface | null;
  return typeof v === 'object' && v !== null && typeof v.glyphs === 'object' && typeof v.resolution === 'number';
}
