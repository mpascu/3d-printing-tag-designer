import { describe, expect, it } from 'vitest';
import { bounds, isSimple, signedArea } from '../src/geometry/polygon';
import { defaultParams, listShapes, outlineOf, shapeIcon } from '../src/shapes/registry';

describe('shape library', () => {
  it('has unique ids', () => {
    const ids = listShapes().map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  for (const shape of listShapes()) {
    describe(shape.name, () => {
      const corners = [
        defaultParams(shape.id),
        Object.fromEntries(shape.params.map((p) => [p.key, p.min])),
        Object.fromEntries(shape.params.map((p) => [p.key, p.max])),
      ];
      it('gives a clean, counter-clockwise, non-crossing outline at default, minimum and maximum size', () => {
        for (const params of corners) {
          const outline = outlineOf(shape.id, params);
          expect(outline.length).toBeGreaterThanOrEqual(3);
          expect(signedArea(outline)).toBeGreaterThan(0);
          expect(isSimple(outline)).toBe(true);
          expect(outline.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
        }
      });
      it('is centred on the origin', () => {
        const b = bounds(outlineOf(shape.id, defaultParams(shape.id)));
        expect(Math.abs(b.cx)).toBeLessThan(0.01);
        expect(Math.abs(b.cy)).toBeLessThan(0.01);
      });
      it('has an icon', () => {
        expect(shapeIcon(shape.id)).toMatch(/^M[\d. -]+L.*Z$/);
      });
    });
  }
});
