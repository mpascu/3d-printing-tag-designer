import { fuseOutline, insetRegions } from './boolean';
import {
  bounds,
  circlePolygon,
  distanceToBoundary,
  pointInPolygon,
  spansAtY,
  type Circle,
  type Polygon,
  type Pt,
} from './polygon';

/** Where text may go. `round` means the usable area is the ellipse inside the box. */
export interface TextArea {
  cx: number;
  cy: number;
  w: number;
  h: number;
  round?: boolean;
}

export type HoleAnchor = 'top' | 'bottom' | 'left' | 'right';

function rectIsFree(poly: Polygon, obstacles: Circle[], x0: number, x1: number, y0: number, y1: number): boolean {
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const edge: Pt[] = [
      { x: x0 + (x1 - x0) * t, y: y0 },
      { x: x0 + (x1 - x0) * t, y: y1 },
      { x: x0, y: y0 + (y1 - y0) * t },
      { x: x1, y: y0 + (y1 - y0) * t },
    ];
    for (const p of edge) {
      if (!pointInPolygon(p, poly)) return false;
      for (const o of obstacles) if (Math.hypot(p.x - o.x, p.y - o.y) < o.r) return false;
    }
  }
  // An obstacle fully inside the rectangle touches none of its edges.
  return !obstacles.some((o) => o.x > x0 && o.x < x1 && o.y > y0 && o.y < y1);
}

export interface RectPreference {
  /**
   * Typical width-to-height ratio of what will go in the rectangle. With it,
   * the search favours the rectangle that lets content of that proportion be
   * largest, rather than the one with the most area (which is often too
   * square for a line of text).
   */
  aspect: number;
  /** Space reserved inside the rectangle on each side, mm. */
  padX: number;
  padY: number;
}

/**
 * Largest axis-aligned rectangle that fits inside a polygon while avoiding the
 * given circles. Works on a grid of sample points, then grows each side until
 * it touches the outline, so the result is tight without being exact.
 */
export function largestInscribedRect(
  poly: Polygon,
  obstacles: Circle[] = [],
  prefer?: RectPreference,
  rows = 56,
  cols = 96,
): TextArea | null {
  const b = bounds(poly);
  if (!(b.w > 0) || !(b.h > 0)) return null;
  const dx = b.w / cols;
  const dy = b.h / rows;

  // Grid corners that are inside the shape and clear of obstacles.
  const inside = new Uint8Array((rows + 1) * (cols + 1));
  for (let r = 0; r <= rows; r++) {
    const y = b.minY + r * dy;
    const spans = spansAtY(poly, y);
    if (spans.length === 0) continue;
    for (let c = 0; c <= cols; c++) {
      const x = b.minX + c * dx;
      if (!spans.some(([a, z]) => x > a && x < z)) continue;
      if (obstacles.some((o) => Math.hypot(x - o.x, y - o.y) < o.r)) continue;
      inside[r * (cols + 1) + c] = 1;
    }
  }
  const cornerIn = (r: number, c: number) => inside[r * (cols + 1) + c] === 1;

  // How good a block of cells is. Area alone by default; with a preference, the
  // size at which content of the given proportion would fit, area breaking ties.
  const score = (wCells: number, hCells: number) => {
    const w = wCells * dx;
    const h = hCells * dy;
    if (!prefer) return w * h;
    const usable = Math.min((w - prefer.padX * 2) / prefer.aspect, h - prefer.padY * 2);
    return Math.max(usable, 0) * 1e6 + w * h;
  };

  // Best all-inside block of cells. The histogram method visits every block
  // that cannot be extended, and the best block is always one of those.
  const heights = new Int32Array(cols);
  let best = { area: 0, r0: 0, r1: 0, c0: 0, c1: 0 };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cellIn = cornerIn(r, c) && cornerIn(r, c + 1) && cornerIn(r + 1, c) && cornerIn(r + 1, c + 1);
      heights[c] = cellIn ? heights[c] + 1 : 0;
    }
    const stack: number[] = [];
    for (let c = 0; c <= cols; c++) {
      const h = c < cols ? heights[c] : 0;
      while (stack.length && heights[stack[stack.length - 1]] >= h) {
        const top = stack.pop()!;
        const left = stack.length ? stack[stack.length - 1] + 1 : 0;
        const area = score(c - left, heights[top]);
        if (area > best.area) best = { area, r0: r - heights[top] + 1, r1: r, c0: left, c1: c - 1 };
      }
      stack.push(c);
    }
  }
  if (best.area === 0) return null;

  let x0 = b.minX + best.c0 * dx;
  let x1 = b.minX + (best.c1 + 1) * dx;
  let y0 = b.minY + best.r0 * dy;
  let y1 = b.minY + (best.r1 + 1) * dy;

  // Grow each side by up to one cell while the rectangle stays clear.
  const grow = (limit: number, apply: (amount: number) => [number, number, number, number]) => {
    let lo = 0;
    let hi = limit;
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      const [a, z, m, n] = apply(mid);
      if (rectIsFree(poly, obstacles, a, z, m, n)) lo = mid;
      else hi = mid;
    }
    return lo;
  };
  x0 -= grow(dx, (a) => [x0 - a, x1, y0, y1]);
  x1 += grow(dx, (a) => [x0, x1 + a, y0, y1]);
  y0 -= grow(dy, (a) => [x0, x1, y0 - a, y1]);
  y1 += grow(dy, (a) => [x0, x1, y0, y1 + a]);

  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}

/**
 * Finds a spot for a mounting hole: starts at the named edge of the shape and
 * walks toward the centre until a hole of radius `r` fits with `gap` of
 * material around it. Falls back to searching the inset safe region so concave
 * or asymmetric shapes (such as crescents) still place the hole near the
 * requested side. Null when the shape is too thin everywhere.
 */
export function findHoleCenter(poly: Polygon, anchor: HoleAnchor, r: number, gap: number): Pt | null {
  const b = bounds(poly);
  const horizontal = anchor === 'left' || anchor === 'right';
  const extent = horizontal ? b.w : b.h;
  const sign = anchor === 'right' || anchor === 'top' ? -1 : 1;
  const edge = anchor === 'left' ? b.minX : anchor === 'right' ? b.maxX : anchor === 'bottom' ? b.minY : b.maxY;
  const step = Math.max(0.1, extent / 400);
  for (let t = r + gap; t <= extent * 0.5; t += step) {
    const p = horizontal ? { x: edge + sign * t, y: b.cy } : { x: b.cx, y: edge + sign * t };
    if (pointInPolygon(p, poly) && distanceToBoundary(p, poly) >= r + gap - 1e-6) return p;
  }

  // Fallback for concave/asymmetric shapes where the centerline misses the lobe.
  const safe = insetRegions(poly, r + gap);
  const candidates = safe.flat();
  if (candidates.length === 0) return null;

  const sb = bounds(candidates);
  const tol = Math.max(0.6, Math.min(sb.w, sb.h) * 0.06);
  let pool: Pt[];
  if (anchor === 'left') {
    pool = candidates.filter((p) => p.x <= sb.minX + tol).sort((a, c) => Math.abs(a.y - sb.cy) - Math.abs(c.y - sb.cy));
  } else if (anchor === 'right') {
    pool = candidates.filter((p) => p.x >= sb.maxX - tol).sort((a, c) => Math.abs(a.y - sb.cy) - Math.abs(c.y - sb.cy));
  } else if (anchor === 'top') {
    pool = candidates.filter((p) => p.y >= sb.maxY - tol).sort((a, c) => Math.abs(a.x - sb.cx) - Math.abs(c.x - sb.cx));
  } else {
    pool = candidates.filter((p) => p.y <= sb.minY + tol).sort((a, c) => Math.abs(a.x - sb.cx) - Math.abs(c.x - sb.cx));
  }
  const pick = pool[0] ?? candidates[0];
  return pointInPolygon(pick, poly) && distanceToBoundary(pick, poly) >= r + gap - 1e-2 ? pick : null;
}

/**
 * Fuses a hanging loop onto the outside of an outline at the named edge: a
 * ring with `rim` of material around a hole of radius `holeR`. The hole sits
 * just clear of the original edge, so the ring overlaps the plate and holds.
 * Null when the ring cannot be joined on.
 */
export function addLoop(outline: Polygon, anchor: HoleAnchor, holeR: number, rim: number): { outline: Polygon; hole: Pt } | null {
  const hole = findLoopCentre([outline], anchor, holeR + LOOP_CLEARANCE);
  const fused = fuseOutline(outline, circlePolygon(hole.x, hole.y, holeR + rim, 48));
  return fused ? { outline: fused, hole } : null;
}

const LOOP_CLEARANCE = 0.5; // plate edge to the rim of the hole, mm

/**
 * Finds where to hang a loop beside a group of shapes: starts outside them on
 * the named side and walks toward their middle, stopping when the point is
 * `reach` away from the nearest edge.
 */
export function findLoopCentre(shapes: Polygon[], anchor: HoleAnchor, reach: number): Pt {
  const b = bounds(shapes.flat());
  const horizontal = anchor === 'left' || anchor === 'right';
  const sign = anchor === 'right' || anchor === 'top' ? -1 : 1;
  const edge = anchor === 'left' ? b.minX : anchor === 'right' ? b.maxX : anchor === 'bottom' ? b.minY : b.maxY;
  const at = (t: number): Pt => (horizontal ? { x: edge + sign * t, y: b.cy } : { x: b.cx, y: edge + sign * t });
  const nearest = (p: Pt) => Math.min(...shapes.map((shape) => distanceToBoundary(p, shape)));
  const limit = (horizontal ? b.w : b.h) / 2;
  let best = at(-(reach + 1));
  for (let t = -(reach + 1); t <= limit; t += 0.1) {
    const p = at(t);
    if (nearest(p) <= reach) break;
    best = p;
  }
  return best;
}
