import { describe, expect, it } from 'vitest';
import { hugOutline } from '../src/geometry/boolean';
import { findLoopCentre } from '../src/geometry/fit';
import { bounds, distanceToBoundary, isSimple, pointInPolygon, signedArea, type Polygon } from '../src/geometry/polygon';
import { countOpenEdges } from '../src/geometry/solid';
import { batchScale, buildLabel, frameOf } from '../src/model/build';
import { defaultSpec, sanitizeSpec, type LabelSpec } from '../src/model/spec';
import { defaultParams } from '../src/shapes/registry';
import { loadFont } from './helpers';

const font = loadFont('poppins');
const box = (x0: number, y0: number, x1: number, y1: number): Polygon => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

const contourSpec = (patch: (s: LabelSpec) => void = () => {}): LabelSpec => {
  const spec = defaultSpec();
  spec.shape = { id: 'contour', params: defaultParams('contour') };
  spec.text.content = 'Basil';
  patch(spec);
  return sanitizeSpec(spec);
};

describe('hugOutline', () => {
  it('follows a shape at the given distance', () => {
    const outline = hugOutline([box(-10, -5, 10, 5)], 3)!;
    const b = bounds(outline);
    expect(b.w).toBeCloseTo(26, 1);
    expect(b.h).toBeCloseTo(16, 1);
    // Corners are rounded, so the area is less than the 26 x 16 box.
    expect(signedArea(outline)).toBeCloseTo(20 * 10 + 2 * 3 * 30 + Math.PI * 9, 0);
  });
  it('joins shapes that are close and fills the gap between them when smoothing is on', () => {
    // Two boxes 4 mm apart. Grown by 3 mm they merge, leaving a notch between
    // their rounded corners that reaches down to y = 7.24 on the centre line.
    const pair = [box(-10, -5, -2, 5), box(2, -5, 10, 5)];
    const sharp = hugOutline(pair, 3, 0)!;
    const smooth = hugOutline(pair, 3, 4)!;
    expect(signedArea(smooth)).toBeGreaterThan(signedArea(sharp));
    expect(pointInPolygon({ x: 0, y: 7.1 }, sharp)).toBe(true);
    expect(pointInPolygon({ x: 0, y: 7.5 }, sharp)).toBe(false);
    expect(pointInPolygon({ x: 0, y: 7.5 }, smooth)).toBe(true);
  });
  it('still returns one piece when the shapes are far apart', () => {
    const outline = hugOutline([box(-40, -5, -30, 5), box(30, -5, 40, 5)], 1, 0)!;
    expect(pointInPolygon({ x: -35, y: 0 }, outline)).toBe(true);
    expect(pointInPolygon({ x: 35, y: 0 }, outline)).toBe(true);
    expect(isSimple(outline)).toBe(true);
  });
  it('fills enclosed gaps', () => {
    // A square ring of four bars: the middle must be solid.
    const ring = [box(-10, -10, 10, -8), box(-10, 8, 10, 10), box(-10, -10, -8, 10), box(8, -10, 10, 10)];
    expect(pointInPolygon({ x: 0, y: 0 }, hugOutline(ring, 1)!)).toBe(true);
  });
});

describe('findLoopCentre', () => {
  it('stops at the requested distance from the nearest edge', () => {
    const shape = box(-10, -5, 10, 5);
    const left = findLoopCentre([shape], 'left', 4);
    expect(left.y).toBeCloseTo(0);
    expect(distanceToBoundary(left, shape)).toBeGreaterThanOrEqual(4);
    expect(distanceToBoundary(left, shape)).toBeLessThan(4.2);
    expect(findLoopCentre([shape], 'top', 4).y).toBeGreaterThan(8.9);
  });
});

describe('text outline shape', () => {
  it('surrounds every letter by at least the outline width, in one solid piece', () => {
    const spec = contourSpec();
    const frame = frameOf(spec, font);
    expect(frame.letters!.length).toBeGreaterThan(0);
    expect(frame.face.holes).toHaveLength(0);
    expect(isSimple(frame.outline)).toBe(true);
    for (const letter of frame.letters!) {
      for (const p of letter.outer) {
        expect(pointInPolygon(p, frame.outline)).toBe(true);
        expect(distanceToBoundary(p, frame.outline)).toBeGreaterThanOrEqual(3 - 0.05);
      }
    }
  });
  it('is centred and sized by the text, which is never shrunk', () => {
    const short = buildLabel(contourSpec(), font);
    const long = buildLabel(contourSpec((s) => { s.text.content = 'Basil and thyme'; }), font);
    const big = buildLabel(contourSpec((s) => { s.text.size = 20; }), font);
    expect(long.size.x).toBeGreaterThan(short.size.x * 2);
    expect(big.size.y).toBeGreaterThan(short.size.y * 1.4);
    expect(short.textShrunk).toBe(false);
    expect(short.textSize).toBe(10);
    const b = bounds(frameOf(contourSpec(), font).outline);
    expect(Math.abs(b.cx)).toBeLessThan(1e-6);
    expect(Math.abs(b.cy)).toBeLessThan(1e-6);
  });
  it('grows with the outline width', () => {
    const thin = buildLabel(contourSpec((s) => { s.shape.params.margin = 2; }), font);
    const wide = buildLabel(contourSpec((s) => { s.shape.params.margin = 6; }), font);
    expect(wide.size.x).toBeCloseTo(thin.size.x + 8, 0);
    expect(wide.size.y).toBeCloseTo(thin.size.y + 8, 0);
  });
  it('stays one piece for spaced-out text with a thin outline and no smoothing', () => {
    const spec = contourSpec((s) => { s.text.content = 'i  i  // .'; s.shape.params.margin = 1; s.shape.params.smoothing = 0; });
    const frame = frameOf(spec, font);
    for (const letter of frame.letters!) expect(pointInPolygon(letter.outer[0], frame.outline)).toBe(true);
    expect(buildLabel(spec, font).warnings).toEqual([]);
  });
  it('adds a loop for the mounting hole, clear of the letters', () => {
    const plain = frameOf(contourSpec(), font);
    const plainWidth = bounds(plain.outline).w;
    for (const anchor of ['left', 'right', 'top'] as const) {
      const frame = frameOf(contourSpec((s) => { s.hole.enabled = true; s.hole.anchor = anchor; }), font);
      const hole = frame.hole!;
      expect(hole, anchor).not.toBeNull();
      expect(pointInPolygon(hole, frame.outline)).toBe(true);
      expect(distanceToBoundary(hole, frame.outline)).toBeGreaterThanOrEqual(hole.r + 2 - 0.05);
      for (const letter of frame.letters!) expect(distanceToBoundary(hole, letter.outer)).toBeGreaterThan(hole.r + 1);
      if (anchor === 'left') expect(hole.x).toBeLessThan(bounds(frame.letters!.flatMap((l) => l.outer)).minX);
      if (anchor !== 'top') expect(bounds(frame.outline).w).toBeGreaterThan(plainWidth + 2);
    }
  });
  it('makes room for a border instead of letting it cover the text', () => {
    const plain = bounds(frameOf(contourSpec(), font).outline);
    const frame = frameOf(contourSpec((s) => { s.border.enabled = true; s.border.width = 2; }), font);
    expect(frame.hasBorder).toBe(true);
    expect(bounds(frame.outline).w).toBeCloseTo(plain.w + 4, 0);
    for (const letter of frame.letters!) for (const p of letter.outer) expect(pointInPolygon(p, frame.inner)).toBe(true);
  });
  it('builds closed solids in every text style, with hole, border and mirror', () => {
    for (const mode of ['raised', 'inlay', 'engraved'] as const) {
      const spec = contourSpec((s) => { s.text.mode = mode; s.text.content = 'Mint & Sage | 2026'; s.hole.enabled = true; s.border.enabled = true; s.mirror = true; });
      const model = buildLabel(spec, font);
      expect(model.warnings).toEqual([]);
      for (const body of model.bodies) expect(countOpenEdges(body.triangles), `${mode} ${body.name}`).toBe(0);
    }
  });
  it('shows a stand-in while the font loads and asks for text when there is none', () => {
    expect(buildLabel(contourSpec(), null).warnings).toEqual([]);
    expect(buildLabel(contourSpec(), null).bodies).toHaveLength(1);
    const empty = buildLabel(contourSpec((s) => { s.text.content = '   '; }), font);
    expect(empty.bodies).toHaveLength(1);
    expect(frameOf(contourSpec((s) => { s.text.content = '   '; }), font).warnings).toHaveLength(1);
  });
  it('rebuilds when the text or the font changes', () => {
    const spec = contourSpec();
    const a = frameOf(spec, font).outline;
    expect(frameOf(spec, font).outline).toBe(a); // remembered
    expect(frameOf(spec, loadFont('lora')).outline).not.toBe(a);
    expect(frameOf(spec, font, 'Other').outline).not.toEqual(a);
  });
  it('gives each batch entry its own outline at full text size', () => {
    const spec = contourSpec();
    expect(batchScale(spec, font, ['Salt', 'Smoked paprika'])).toEqual({ scale: 1, tightest: 'Salt' });
    const salt = buildLabel(spec, font, { text: 'Salt' });
    const paprika = buildLabel(spec, font, { text: 'Smoked paprika' });
    expect(paprika.size.x).toBeGreaterThan(salt.size.x * 2);
    expect(salt.textSize).toBe(10);
  });
});
