import { describe, expect, it } from 'vitest';
import { flatDesign, flatSpec } from '../src/model/flat';
import { defaultSpec, sanitizeSpec } from '../src/model/spec';
import { hasShape } from '../src/shapes/registry';
import { loadFont } from './helpers';

const ONLY_PATHS = /^[MLZ0-9 .-]*$/;
const rings = (path: string) => path.split('Z').length - 1;

describe('a design seen from above', () => {
  it('has the plate with its hole, the border and the letters', () => {
    const spec = sanitizeSpec({ ...defaultSpec(), text: { content: 'oo' }, hole: { enabled: true }, border: { enabled: true, matchTextColour: true } });
    const flat = flatSpec(spec, loadFont());
    expect(rings(flat.plate!)).toBe(2);
    expect(rings(flat.border!)).toBe(2);
    expect(flat.borderInText).toBe(true);
    // Two letters, each with a hole.
    expect(rings(flat.art)).toBe(4);
    expect(flat.box).toEqual([-30, -10, 60, 20]);
    for (const path of [flat.plate!, flat.border!, flat.art]) expect(path).toMatch(ONLY_PATHS);
  });
  it('draws artwork a design brings, and leaves the registry as it was', () => {
    const draw = (r: number) => ({
      spec: sanitizeSpec(defaultSpec()),
      artwork: { id: 'same', svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><circle cx="20" cy="20" r="${r}"/></svg>`, name: 'Dot', size: { min: 40, max: 160, default: 90 }, holeAnchors: ['top' as const] },
    });
    const square = { ...draw(10), artwork: { ...draw(10).artwork, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="30" height="30"/></svg>' } };
    const dot = flatDesign(draw(10), loadFont());
    expect(rings(dot.art)).toBeGreaterThan(0);
    // The same id with another drawing is another picture.
    expect(flatDesign(square, loadFont()).plate).not.toBe(dot.plate);
    expect(hasShape('art:same')).toBe(false);
  });
  it('has no plate without a base', () => {
    const flat = flatSpec(sanitizeSpec({ ...defaultSpec(), base: false, text: { content: '' } }), loadFont());
    expect(flat.plate).toBeNull();
    expect(rings(flat.art)).toBe(1);
  });
});
