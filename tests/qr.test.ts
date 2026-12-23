import { describe, expect, it } from 'vitest';
import { bounds, signedArea } from '../src/geometry/polygon';
import { compactLink, qrMatrix, qrRegions } from '../src/geometry/qr';
import { countOpenEdges, Mesh } from '../src/geometry/solid';

const FINDER = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];

const block = (m: boolean[][], row: number, col: number) =>
  Array.from({ length: 7 }, (_, r) => Array.from({ length: 7 }, (_, c) => (m[row + r][col + c] ? '1' : '0')).join(''));

describe('qrMatrix', () => {
  it('fits the site link in the smallest code, with its three finder patterns', () => {
    const m = qrMatrix('HTTPS://3DTAG.APP')!;
    expect(m).toHaveLength(21);
    expect(m.every((row) => row.length === 21)).toBe(true);
    expect(block(m, 0, 0)).toEqual(FINDER);
    expect(block(m, 0, 14)).toEqual(FINDER);
    expect(block(m, 14, 0)).toEqual(FINDER);
    expect(block(m, 14, 14)).not.toEqual(FINDER);
  });

  it('grows with the text and handles any characters', () => {
    expect(qrMatrix('https://3dtag.app')).toHaveLength(25);
    expect(qrMatrix('0123456789')).toHaveLength(21);
    const long = qrMatrix('Grüße, 你好! '.repeat(20))!;
    expect(long.length).toBeGreaterThan(40);
    expect(long.length % 4).toBe(1);
  });

  it('returns null when there is nothing to encode or too much', () => {
    expect(qrMatrix('')).toBeNull();
    expect(qrMatrix('x'.repeat(5000))).toBeNull();
  });
});

describe('compactLink', () => {
  it('capitalises a link to a whole site, and nothing where capitals could matter', () => {
    expect(compactLink('https://3dtag.app')).toBe('HTTPS://3DTAG.APP');
    expect(compactLink('http://shop.example.com:8080/')).toBe('HTTP://SHOP.EXAMPLE.COM:8080/');
    for (const kept of ['https://3dtag.app/de', 'https://3dtag.app?d=aB', 'https://user@3dtag.app', 'Hello', 'WIFI:S:home;;']) expect(compactLink(kept)).toBe(kept);
  });
});

describe('qrRegions', () => {
  const modules = qrMatrix('HTTPS://3DTAG.APP')!;
  const square = { cx: 5, cy: -3, size: 21 };
  const regions = qrRegions(modules, square);

  it('fills the square with the dark modules', () => {
    const b = bounds(regions.flatMap((region) => region.outer));
    expect(b.minX).toBeGreaterThanOrEqual(square.cx - square.size / 2);
    expect(b.maxX).toBeLessThanOrEqual(square.cx + square.size / 2);
    expect(b.minY).toBeGreaterThanOrEqual(square.cy - square.size / 2);
    expect(b.maxY).toBeLessThanOrEqual(square.cy + square.size / 2);
    expect(b.w).toBeGreaterThan(square.size - 0.1);
    expect(b.h).toBeGreaterThan(square.size - 0.1);

    const dark = modules.flat().filter(Boolean).length;
    const area = regions.reduce((sum, region) => sum + signedArea(region.outer) + region.holes.reduce((s, hole) => s + signedArea(hole), 0), 0);
    expect(area).toBeGreaterThan(dark * 0.9);
    expect(area).toBeLessThan(dark);
  });

  it('puts the first row at the top and the first column on the left', () => {
    // The top-left module of a finder pattern is dark; the one just outside it (row 7) is light.
    const inside = (x: number, y: number) =>
      regions.some((region) => {
        const b = bounds(region.outer);
        return x > b.minX && x < b.maxX && y > b.minY && y < b.maxY;
      });
    expect(inside(square.cx - 10, square.cy + 10)).toBe(true);
    // Bottom-right corner has no finder pattern, so no region spans a full 7x7 block there.
    const corner = regions.filter((region) => {
      const b = bounds(region.outer);
      return b.w > 6.9 && b.h > 6.9;
    });
    expect(corner).toHaveLength(3);
    expect(corner.every((region) => { const b = bounds(region.outer); return b.cx < square.cx || b.cy > square.cy; })).toBe(true);
  });

  it('keeps modules that meet at a corner apart, so the solid is closed', () => {
    const points = new Set<string>();
    for (const ring of regions.flatMap((region) => [region.outer, ...region.holes])) {
      for (const p of ring) {
        const key = `${p.x.toFixed(4)},${p.y.toFixed(4)}`;
        expect(points.has(key)).toBe(false);
        points.add(key);
      }
    }
    const mesh = new Mesh();
    for (const region of regions) mesh.prism(region, 0, 0.4);
    expect(countOpenEdges(mesh.toArray())).toBe(0);
  });
});
