import { describe, expect, it } from 'vitest';
import { insetPolygon, unionRegions } from '../src/geometry/boolean';
import { circleField, outlineFromField, subtract } from '../src/geometry/field';
import { findHoleCenter, largestInscribedRect } from '../src/geometry/fit';
import { layoutLines } from '../src/geometry/layout';
import { bounds, circlePolygon, clean, distanceToBoundary, pointInPolygon, roundedRect, signedArea } from '../src/geometry/polygon';
import { countOpenEdges, Mesh, mirrorX } from '../src/geometry/solid';

const square = (s: number) => [
  { x: -s, y: -s },
  { x: s, y: -s },
  { x: s, y: s },
  { x: -s, y: s },
];

describe('polygon helpers', () => {
  it('removes duplicate and collinear points', () => {
    const messy = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
    expect(clean(messy)).toHaveLength(4);
  });
  it('builds a rounded rectangle with the right area', () => {
    const area = signedArea(roundedRect(60, 20, 5, 32));
    expect(area).toBeCloseTo(60 * 20 - (4 - Math.PI) * 25, 0);
  });
});

describe('fields', () => {
  it('traces a circle', () => {
    const outline = outlineFromField(circleField(0, 0, 10), { minX: -10, maxX: 10, minY: -10, maxY: 10 })!;
    expect(signedArea(outline)).toBeCloseTo(Math.PI * 100, -1);
    for (const p of outline) expect(Math.hypot(p.x, p.y)).toBeCloseTo(10, 1);
  });
  it('traces a difference of circles as one closed loop', () => {
    const outline = outlineFromField(subtract(circleField(0, 0, 10), circleField(5, 0, 9)), { minX: -10, maxX: 10, minY: -10, maxY: 10 })!;
    expect(signedArea(outline)).toBeGreaterThan(50);
    expect(bounds(outline).minX).toBeCloseTo(-10, 0);
  });
});

describe('boolean operations', () => {
  it('insets a square evenly on every side, keeping its corners', () => {
    const inner = insetPolygon(square(20), 3)!;
    const b = bounds(inner);
    expect(inner).toHaveLength(4);
    expect(b.w).toBeCloseTo(34, 3);
    expect(b.h).toBeCloseTo(34, 3);
    expect(insetPolygon(square(2), 3)).toBeNull();
  });
  it('fuses overlapping strokes into one outline', () => {
    const bar = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    const regions = unionRegions([bar(0, 0, 2, 10), bar(0, 4, 8, 6)]);
    expect(regions).toHaveLength(1);
    expect(regions[0].holes).toHaveLength(0);
    expect(signedArea(regions[0].outer)).toBeCloseTo(20 + 16 - 4);
  });
  it('keeps holes with the outline that contains them, whichever way they wind', () => {
    const ring = [...circlePolygon(0, 0, 5, 32)].reverse();
    const regions = unionRegions([ring, circlePolygon(0, 0, 2, 16), [...circlePolygon(20, 0, 3, 16)].reverse()]);
    expect(regions).toHaveLength(2);
    const big = regions.find((r) => signedArea(r.outer) > 50)!;
    expect(big.holes).toHaveLength(1);
    expect(signedArea(big.holes[0])).toBeLessThan(0);
  });
});

describe('largestInscribedRect', () => {
  it('fills a rectangle', () => {
    const r = largestInscribedRect(roundedRect(60, 20, 0))!;
    expect(r.w).toBeCloseTo(60, 0);
    expect(r.h).toBeCloseTo(20, 0);
    expect(r.cx).toBeCloseTo(0, 0);
  });
  it('stays inside a circle', () => {
    const disc = circlePolygon(0, 0, 20, 96);
    const r = largestInscribedRect(disc)!;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      expect(pointInPolygon({ x: r.cx + (sx * r.w) / 2 * 0.999, y: r.cy + (sy * r.h) / 2 * 0.999 }, disc)).toBe(true);
    }
    expect(r.w * r.h).toBeGreaterThan(0.9 * 800); // the ideal is the 28.3 mm square
  });
  it('prefers a wide rectangle when asked to suit a line of text', () => {
    // A tall cross: the upright has more area, the crossbar suits text better.
    const cross = [{ x: -6, y: -30 }, { x: 6, y: -30 }, { x: 6, y: -5 }, { x: 25, y: -5 }, { x: 25, y: 5 }, { x: 6, y: 5 }, { x: 6, y: 30 }, { x: -6, y: 30 }, { x: -6, y: 5 }, { x: -25, y: 5 }, { x: -25, y: -5 }, { x: -6, y: -5 }];
    const byArea = largestInscribedRect(cross)!;
    expect(byArea.h).toBeGreaterThan(byArea.w);
    const forText = largestInscribedRect(cross, [], { aspect: 3, padX: 2, padY: 1 })!;
    expect(forText.w).toBeCloseTo(50, 0);
    expect(forText.h).toBeCloseTo(10, 0);
  });
  it('keeps clear of an obstacle', () => {
    const r = largestInscribedRect(roundedRect(60, 20, 0), [{ x: 24, y: 0, r: 4 }])!;
    expect(r.cx + r.w / 2).toBeLessThanOrEqual(20.01);
    expect(r.w).toBeGreaterThan(48);
  });
});

describe('findHoleCenter', () => {
  it('places a hole just inside the chosen edge', () => {
    const p = findHoleCenter(roundedRect(60, 20, 0), 'right', 1.5, 2)!;
    expect(p.x).toBeCloseTo(30 - 3.5, 1);
    expect(p.y).toBeCloseTo(0, 5);
  });
  it('walks inward where the shape is too thin at the edge', () => {
    const diamond = [{ x: 30, y: 0 }, { x: 0, y: 20 }, { x: -30, y: 0 }, { x: 0, y: -20 }];
    const p = findHoleCenter(diamond, 'top', 1.5, 2)!;
    expect(distanceToBoundary(p, diamond)).toBeGreaterThanOrEqual(3.5 - 1e-3);
    expect(p.y).toBeLessThan(20 - 3.5);
  });
  it('gives up when nothing fits', () => {
    expect(findHoleCenter(roundedRect(60, 5, 0), 'right', 2, 2)).toBeNull();
  });
});

describe('layoutLines', () => {
  const area = { cx: 0, cy: 0, w: 60, h: 20 };
  const base = { gap: 2, area, padX: 4, padY: 1, align: 'center' as const, offsetY: 0 };
  it('keeps text at full size when it fits and centres it', () => {
    const out = layoutLines({ ...base, lines: [{ minX: 1, minY: 0, w: 30, h: 8 }] })!;
    expect(out.scale).toBe(1);
    expect(out.offsets[0].dx).toBeCloseTo(-16);
    expect(out.offsets[0].dy).toBeCloseTo(-4);
  });
  it('shrinks text that is too wide', () => {
    const out = layoutLines({ ...base, lines: [{ minX: 0, minY: 0, w: 104, h: 8 }] })!;
    expect(out.scale).toBeCloseTo(0.5);
  });
  it('aligns left and right against the padding', () => {
    const line = { minX: 0, minY: 0, w: 20, h: 8 };
    expect(layoutLines({ ...base, align: 'left', lines: [line] })!.offsets[0].dx).toBeCloseTo(-26);
    expect(layoutLines({ ...base, align: 'right', lines: [line] })!.offsets[0].dx).toBeCloseTo(6);
  });
  it('stacks lines top to bottom and limits the vertical nudge', () => {
    const out = layoutLines({ ...base, offsetY: 99, lines: [{ minX: 0, minY: 0, w: 20, h: 8 }, { minX: 0, minY: 0, w: 10, h: 4 }] })!;
    expect(out.offsets[0].dy).toBeGreaterThan(out.offsets[1].dy);
    expect(out.offsets[0].dy + 8).toBeCloseTo(9); // top of block touches the top padding
  });
  it('respects a batch-wide maximum scale', () => {
    expect(layoutLines({ ...base, maxScale: 0.4, lines: [{ minX: 0, minY: 0, w: 20, h: 8 }] })!.scale).toBe(0.4);
  });
  it('keeps the block inside a round area', () => {
    const out = layoutLines({ ...base, area: { cx: 0, cy: 0, w: 40, h: 40, round: true }, padX: 0, padY: 0, lines: [{ minX: 0, minY: 0, w: 60, h: 10 }] })!;
    expect(Math.hypot(30 * out.scale, 5 * out.scale)).toBeLessThanOrEqual(20.001);
  });
  it('returns null when there is no room', () => {
    expect(layoutLines({ ...base, padX: 40, lines: [{ minX: 0, minY: 0, w: 20, h: 8 }] })).toBeNull();
  });
});

describe('solids', () => {
  const plate = { outer: roundedRect(40, 20, 3), holes: [[...circlePolygon(14, 0, 2, 24)].reverse()] };
  it('builds a closed prism, holes included', () => {
    const mesh = new Mesh().prism(plate, 0, 3).toArray();
    expect(mesh.length).toBeGreaterThan(0);
    expect(countOpenEdges(mesh)).toBe(0);
  });
  it('builds a closed plate with pockets and islands', () => {
    const letter = { outer: circlePolygon(-6, 0, 5, 24), holes: [[...circlePolygon(-6, 0, 2, 16)].reverse()] };
    const mesh = new Mesh().pocketedPlate(plate, [letter], 2, 3).toArray();
    expect(countOpenEdges(mesh)).toBe(0);
  });
  it('stays closed when pocket edges line up with each other and with the plate', () => {
    // Three square pockets on one baseline, level with a corner point of the plate.
    const box = (x: number) => [{ x, y: -3 }, { x: x + 4, y: -3 }, { x: x + 4, y: 3 }, { x, y: 3 }];
    const outer = [{ x: -20, y: -10 }, { x: 20, y: -10 }, { x: 20, y: -3 }, { x: 22, y: -3 }, { x: 22, y: 10 }, { x: -20, y: 10 }];
    const letters = [-12, -2, 8].map((x) => ({ outer: box(x), holes: [] }));
    const mesh = new Mesh().pocketedPlate({ outer, holes: [] }, letters, 2, 3).toArray();
    expect(countOpenEdges(mesh)).toBe(0);
  });
  it('stays closed when mirrored', () => {
    const mesh = mirrorX(new Mesh().prism(plate, 0, 3).toArray());
    expect(countOpenEdges(mesh)).toBe(0);
    expect(Math.min(...Array.from(mesh).filter((_, i) => i % 3 === 0))).toBeCloseTo(-20);
  });
});
