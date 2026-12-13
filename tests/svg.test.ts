import { describe, expect, it } from 'vitest';
import { clipRegions, strokePaths } from '../src/geometry/boolean';
import { bounds } from '../src/geometry/polygon';
import { parseSvg } from '../src/shapes/svg';

const svg = (body: string, viewBox = '0 0 100 100') => `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${body}</svg>`;
const boundsOf = (source: string, item = 0) => bounds(parseSvg(source).items[item].paths.flatMap((p) => p.points));

describe('parseSvg', () => {
  it('parses a rect into one closed 4-point path', () => {
    const doc = parseSvg(svg('<rect x="1" y="2" width="3" height="4"/>'));
    expect(doc.items).toHaveLength(1);
    const [path] = doc.items[0].paths;
    expect(path.closed).toBe(true);
    expect(path.points).toHaveLength(4);
    const b = bounds(path.points);
    expect([b.minX, b.maxX, b.minY, b.maxY]).toEqual([1, 4, 2, 6]);
    expect(doc.items[0].fill).toBe(true);
    expect(doc.items[0].strokeWidth).toBe(0);
  });

  it('applies nested transforms', () => {
    const b = boundsOf(svg('<g transform="translate(10 0)"><circle cx="0" cy="0" r="1" transform="scale(2)"/></g>'));
    expect(b.minX).toBeCloseTo(8, 2);
    expect(b.maxX).toBeCloseTo(12, 2);
  });

  it('inherits stroke from the group and scales its width', () => {
    const doc = parseSvg(svg('<g stroke="#000" stroke-width="1" fill="none" transform="scale(2)"><line x1="0" y1="0" x2="5" y2="0"/></g>'));
    const item = doc.items[0];
    expect(item.fill).toBe(false);
    expect(item.strokeWidth).toBeCloseTo(2);
    expect(item.paths).toHaveLength(1);
    expect(item.paths[0].closed).toBe(false);
    expect(item.paths[0].points[1].x).toBeCloseTo(10);
  });

  it('handles relative, smooth and arc commands', () => {
    const doc = parseSvg(svg('<path d="M0 0 h10 a5 5 0 0 1 0 10 h-10 z"/>'));
    expect(doc.items[0].paths[0].closed).toBe(true);
    const b = boundsOf(svg('<path d="M0 0 h10 a5 5 0 0 1 0 10 h-10 z"/>'));
    expect(b.minX).toBeCloseTo(0, 1);
    expect(b.maxX).toBeCloseTo(15, 1);
    expect(b.minY).toBeCloseTo(0, 1);
    expect(b.maxY).toBeCloseTo(10, 1);
    const smooth = boundsOf(svg('<path d="M0,0 C0,10 10,10 10,0 S20,-10 20,0 q5,10 10,0 t10,0"/>'));
    expect(smooth.maxX).toBeCloseTo(40, 3);
    expect(smooth.minY).toBeCloseTo(-7.5, 1);
    expect(smooth.maxY).toBeCloseTo(7.5, 1);
  });

  it('splits a path with several sub-paths', () => {
    const doc = parseSvg(svg('<path d="M0 0 L1 0 L1 1 Z M5 5 L6 5"/>'));
    expect(doc.items[0].paths.map((p) => p.closed)).toEqual([true, false]);
  });

  it('reads the viewBox and ids, and skips what it does not know', () => {
    const doc = parseSvg(svg('<!-- note --><defs><circle r="3"/></defs><text>hi</text><polygon id="tri" points="0,0 4,0 2,3"/>', '-5 -5 20 10'));
    expect(doc.viewBox).toEqual({ x: -5, y: -5, w: 20, h: 10 });
    expect(doc.items).toHaveLength(1);
    expect(doc.items[0].id).toBe('tri');
  });

  it('rotates about a point', () => {
    const b = boundsOf(svg('<line x1="10" y1="10" x2="20" y2="10" transform="rotate(90 10 10)" stroke="black"/>'));
    expect(b.maxY).toBeCloseTo(20, 4);
    expect(b.maxX).toBeCloseTo(10, 4);
  });
});

describe('stroke and clip helpers', () => {
  it('strokePaths gives a line its width', () => {
    const rings = strokePaths(
      [
        {
          points: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
          ],
          closed: false,
        },
      ],
      2,
    );
    const b = bounds(rings.flat());
    expect(b.minX).toBeCloseTo(-1, 1);
    expect(b.maxX).toBeCloseTo(11, 1);
    expect(b.minY).toBeCloseTo(-1, 1);
    expect(b.maxY).toBeCloseTo(1, 1);
  });

  it('strokePaths on a closed line leaves the middle open', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const regions = clipRegions(strokePaths([{ points: square, closed: true }], 1), [
      [
        { x: -5, y: -5 },
        { x: 15, y: -5 },
        { x: 15, y: 15 },
        { x: -5, y: 15 },
      ],
    ]);
    expect(regions).toHaveLength(1);
    expect(regions[0].holes).toHaveLength(1);
  });

  it('clipRegions drops what falls outside', () => {
    const sq = (x: number) => [
      { x, y: 0 },
      { x: x + 2, y: 0 },
      { x: x + 2, y: 2 },
      { x, y: 2 },
    ];
    const regions = clipRegions([sq(0), sq(10)], [sq(-1).map((p) => ({ x: p.x * 2, y: p.y * 2 - 1 }))]);
    expect(regions).toHaveLength(1);
    expect(bounds(regions[0].outer).maxX).toBeCloseTo(2, 3);
  });
});
