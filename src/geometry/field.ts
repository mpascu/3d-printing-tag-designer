import { clean, orient, signedArea, simplify, type Polygon, type Pt } from './polygon';

/**
 * Signed distance fields: a function that is negative inside a shape and
 * positive outside. Compound outlines (a cloud, a bone, a crescent) are much
 * easier to describe as unions and differences of simple fields than as
 * hand-drawn paths.
 */
export type Field = (x: number, y: number) => number;

export const circleField =
  (cx: number, cy: number, r: number): Field =>
  (x, y) =>
    Math.hypot(x - cx, y - cy) - r;

export const boxField =
  (cx: number, cy: number, halfW: number, halfH: number, radius = 0): Field =>
  (x, y) => {
    const dx = Math.abs(x - cx) - (halfW - radius);
    const dy = Math.abs(y - cy) - (halfH - radius);
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
  };

export const union =
  (...fields: Field[]): Field =>
  (x, y) =>
    Math.min(...fields.map((f) => f(x, y)));

export const subtract =
  (a: Field, b: Field): Field =>
  (x, y) =>
    Math.max(a(x, y), -b(x, y));

export const intersect =
  (...fields: Field[]): Field =>
  (x, y) =>
    Math.max(...fields.map((f) => f(x, y)));

interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Traces the zero contour of a field with marching squares and returns every
 * closed loop it finds, counter-clockwise, largest first.
 */
export function traceContours(field: Field, box: Box, resolution = 128): Polygon[] {
  const span = Math.max(box.maxX - box.minX, box.maxY - box.minY);
  const cell = span / resolution;
  const nx = Math.ceil((box.maxX - box.minX) / cell) + 2;
  const ny = Math.ceil((box.maxY - box.minY) / cell) + 2;
  const x0 = box.minX - cell;
  const y0 = box.minY - cell;

  const values = new Float64Array((nx + 1) * (ny + 1));
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const v = field(x0 + i * cell, y0 + j * cell);
      // Exact zeros would put a crossing on a grid corner; nudge them outside.
      values[j * (nx + 1) + i] = v === 0 ? 1e-12 : v;
    }
  }
  const at = (i: number, j: number) => values[j * (nx + 1) + i];

  // Crossings live on grid edges. Each edge gets a stable key so the two cells
  // sharing it agree on the vertex.
  const hKey = (i: number, j: number) => j * (2 * nx + 1) + i;
  const vKey = (i: number, j: number) => j * (2 * nx + 1) + nx + i;
  const points = new Map<number, Pt>();
  const crossing = (key: number, ax: number, ay: number, av: number, bx: number, by: number, bv: number) => {
    if (!points.has(key)) {
      const t = av / (av - bv);
      points.set(key, { x: ax + (bx - ax) * t, y: ay + (by - ay) * t });
    }
    return key;
  };

  const next = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    (next.get(a) ?? next.set(a, []).get(a)!).push(b);
    (next.get(b) ?? next.set(b, []).get(b)!).push(a);
  };

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const xa = x0 + i * cell;
      const ya = y0 + j * cell;
      const xb = xa + cell;
      const yb = ya + cell;
      const bl = at(i, j);
      const br = at(i + 1, j);
      const tr = at(i + 1, j + 1);
      const tl = at(i, j + 1);
      const code = (bl < 0 ? 1 : 0) | (br < 0 ? 2 : 0) | (tr < 0 ? 4 : 0) | (tl < 0 ? 8 : 0);
      if (code === 0 || code === 15) continue;

      const bottom = () => crossing(hKey(i, j), xa, ya, bl, xb, ya, br);
      const top = () => crossing(hKey(i, j + 1), xa, yb, tl, xb, yb, tr);
      const left = () => crossing(vKey(i, j), xa, ya, bl, xa, yb, tl);
      const right = () => crossing(vKey(i + 1, j), xb, ya, br, xb, yb, tr);

      switch (code) {
        case 1:
        case 14:
          link(left(), bottom());
          break;
        case 2:
        case 13:
          link(bottom(), right());
          break;
        case 4:
        case 11:
          link(right(), top());
          break;
        case 8:
        case 7:
          link(top(), left());
          break;
        case 3:
        case 12:
          link(left(), right());
          break;
        case 6:
        case 9:
          link(bottom(), top());
          break;
        case 5:
        case 10: {
          // Saddle: two opposite corners are inside. If the cell centre is inside
          // too they form one piece, and the contour cuts off the other two corners.
          const centreInside = field(xa + cell / 2, ya + cell / 2) < 0;
          if ((code === 5) === centreInside) {
            link(left(), top());
            link(bottom(), right());
          } else {
            link(left(), bottom());
            link(right(), top());
          }
          break;
        }
      }
    }
  }

  const loops: Polygon[] = [];
  const used = new Set<number>();
  for (const start of next.keys()) {
    if (used.has(start)) continue;
    const ring: Polygon = [];
    let prev = -1;
    let current = start;
    while (!used.has(current)) {
      used.add(current);
      ring.push(points.get(current)!);
      const options = next.get(current)!;
      const step = options.find((k) => k !== prev && !used.has(k));
      if (step === undefined) break;
      prev = current;
      current = step;
    }
    const tidy = clean(simplify(ring, cell * 0.04));
    if (tidy.length >= 3) loops.push(orient(tidy, true));
  }
  return loops.sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)));
}

/** Largest outline of a field, or null when the field is empty. */
export function outlineFromField(field: Field, box: Box, resolution = 128): Polygon | null {
  return traceContours(field, box, resolution)[0] ?? null;
}
