import { afterEach, describe, expect, it } from 'vitest';
import { bounds, isSimple, signedArea } from '../src/geometry/polygon';
import type { ArtworkRecord } from '../src/shapes/artwork';
import {
  artworkOf,
  defaultParams,
  getShape,
  hasShape,
  listCustomShapes,
  listShapes,
  outlineOf,
  registerArtwork,
  shapeIcon,
  unregisterArtwork,
} from '../src/shapes/registry';
import { parseSvg } from '../src/shapes/svg';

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

describe('custom shapes', () => {
  const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20">
  <rect x="0.5" y="0.5" width="39" height="19" fill="none" stroke="#000" stroke-width="1"/>
  <circle cx="8" cy="5" r="2"/>
</svg>`;
  const record = (id: string, svg = SAMPLE): ArtworkRecord => ({ id, svg, name: 'Sample', size: { min: 20, max: 200, default: 84 }, holeAnchors: ['top'] });

  afterEach(() => listCustomShapes().forEach((shape) => unregisterArtwork(shape.id)));

  it('resolves a registered art: id like any other shape', () => {
    const id = registerArtwork(record('one'));
    expect(id).toBe('art:one');
    expect(hasShape(id)).toBe(true);
    expect(getShape(id)).toMatchObject({ id, name: 'Sample', group: 'custom', holeAnchors: ['top'] });
    expect(defaultParams(id)).toEqual({ size: 84 });
    expect(listCustomShapes().map((shape) => shape.id)).toEqual([id]);
    expect(listShapes().some((shape) => shape.id === id)).toBe(false);
    expect(artworkOf(id)).toEqual(record('one'));

    const outline = outlineOf(id, defaultParams(id));
    expect(signedArea(outline)).toBeGreaterThan(0);
    expect(isSimple(outline)).toBe(true);
    expect(bounds(outline).w).toBeCloseTo(84, 1);
    expect(shapeIcon(id)).toMatch(/^M[\d. -]+L.*Z$/);
  });

  it('falls back to the rectangle for an art: id that is not registered', () => {
    expect(hasShape('art:nobody')).toBe(false);
    expect(getShape('art:nobody').id).toBe('rectangle');
    const id = registerArtwork(record('two'));
    unregisterArtwork(id);
    expect(hasShape(id)).toBe(false);
    expect(getShape(id).id).toBe('rectangle');
    expect(listCustomShapes()).toEqual([]);
  });

  it('files different artwork that arrives under a taken id under its own name', () => {
    const first = registerArtwork(record('same'));
    const other = SAMPLE.replace('r="2"', 'r="3"');
    const second = registerArtwork(record('same', other));
    expect(second).not.toBe(first);
    expect(second).toMatch(/^art:[0-9a-f]{16}$/);
    expect(artworkOf(first)?.svg).toBe(SAMPLE);
    expect(artworkOf(second)?.svg).toBe(other);
    // The same artwork again is the same shape.
    expect(registerArtwork(record('same'))).toBe(first);
  });

  it('supports unlisted custom shapes that stay usable without appearing in listCustomShapes', () => {
    const id = registerArtwork(record('unlisted'), { listed: false });
    expect(hasShape(id)).toBe(true);
    expect(getShape(id).id).toBe(id);
    expect(artworkOf(id)).toEqual(record('unlisted'));
    expect(listCustomShapes()).toEqual([]);

    // Promoting to listed adds it to listCustomShapes under the same id.
    expect(registerArtwork(record('unlisted'), { listed: true })).toBe(id);
    expect(listCustomShapes().map((shape) => shape.id)).toEqual([id]);

    // Demoting back hides it again without breaking resolution.
    expect(registerArtwork(record('unlisted'), { listed: false })).toBe(id);
    expect(hasShape(id)).toBe(true);
    expect(listCustomShapes()).toEqual([]);
    unregisterArtwork(id);
  });

  it('does not make a shape of artwork that cannot be used', () => {
    const id = registerArtwork(record('empty', '<svg viewBox="0 0 1 1"></svg>'));
    expect(hasShape(id)).toBe(false);
    expect(getShape(id).id).toBe('rectangle');
    expect(listCustomShapes()).toEqual([]);
  });

  it('draws only the drawing elements of artwork that carries a script', () => {
    const hostile = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20" onload="alert(1)">
  <script>alert(2)</script>
  <script><![CDATA[ <rect x="0" y="0" width="400" height="400"/> ]]></script>
  <foreignObject width="40" height="20"><rect x="0" y="0" width="400" height="400"/></foreignObject>
  <rect x="0.5" y="0.5" width="39" height="19" fill="none" stroke="#000" stroke-width="1" onclick="alert(3)"/>
  <circle cx="8" cy="5" r="2" onload="alert(4)"/>
  <image href="https://example.com/track.png" width="40" height="20"/>
</svg>`;
    expect(parseSvg(hostile).items).toHaveLength(2);
    const id = registerArtwork(record('hostile', hostile));
    expect(hasShape(id)).toBe(true);
    const clean = registerArtwork(record('clean'));
    // The same plate and the same two pieces of artwork as the drawing without the extras.
    expect(outlineOf(id, { size: 84 })).toEqual(outlineOf(clean, { size: 84 }));
    expect(getShape(id).artwork!({ size: 84 }).regions).toEqual(getShape(clean).artwork!({ size: 84 }).regions);
    expect(shapeIcon(id)).not.toMatch(/script|alert|href/);
  });
});
