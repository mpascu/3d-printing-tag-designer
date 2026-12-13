/** 2D polygon helpers. Plain data and pure functions; no three.js here. */

export interface Pt {
  x: number;
  y: number;
}

/** A closed ring of points. The last point connects back to the first. */
export type Polygon = Pt[];

/** A filled area: counter-clockwise outer ring with clockwise holes. */
export interface Region {
  outer: Polygon;
  holes: Polygon[];
}

export interface Circle {
  x: number;
  y: number;
  r: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

export function signedArea(poly: Polygon): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** Returns the ring wound counter-clockwise (ccw = true) or clockwise. */
export function orient(poly: Polygon, ccw: boolean): Polygon {
  return signedArea(poly) > 0 === ccw ? poly : [...poly].reverse();
}

export function bounds(poly: Polygon): Bounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

/**
 * Drops repeated points and points that lie on a straight line between their
 * neighbours. Solids are built from caps and walls that must share exactly the
 * same boundary vertices, and the triangulator silently removes such points
 * from caps, so they are removed up front for both.
 */
export function clean(poly: Polygon, eps = 1e-9): Polygon {
  let ring = poly.filter((p, i) => {
    const q = poly[(i + 1) % poly.length];
    return Math.abs(p.x - q.x) > eps || Math.abs(p.y - q.y) > eps;
  });
  for (let pass = 0; pass < 8; pass++) {
    const n = ring.length;
    if (n < 3) return [];
    const kept = ring.filter((b, i) => {
      const a = ring[(i + n - 1) % n];
      const c = ring[(i + 1) % n];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      const scale = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y);
      return Math.abs(cross) > eps * Math.max(scale, eps);
    });
    if (kept.length === n) break;
    ring = kept;
  }
  return ring.length >= 3 ? ring : [];
}

export function pointInPolygon(p: Pt, poly: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Shortest distance from a point to the polygon's edge (always positive). */
export function distanceToBoundary(p: Pt, poly: Polygon): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const d = distToSegment(p, poly[i], poly[(i + 1) % poly.length]);
    if (d < best) best = d;
  }
  return best;
}

/** Sorted x-intervals where the horizontal line at `y` is inside the polygon. */
export function spansAtY(poly: Polygon, y: number): [number, number][] {
  const xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
  }
  xs.sort((m, n) => m - n);
  const spans: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) spans.push([xs[i], xs[i + 1]]);
  return spans;
}

/** Centres the polygon on its bounding box and scales its longest side to `size`. */
export function fitToSize(poly: Polygon, size: number): Polygon {
  const b = bounds(poly);
  const k = size / Math.max(b.w, b.h);
  return poly.map((p) => ({ x: (p.x - b.cx) * k, y: (p.y - b.cy) * k }));
}

export function circlePolygon(cx: number, cy: number, r: number, segments = 64): Polygon {
  const pts: Polygon = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

export function ellipsePolygon(rx: number, ry: number, segments = 72): Polygon {
  const pts: Polygon = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry });
  }
  return pts;
}

/** Rounded rectangle centred on the origin, counter-clockwise. */
export function roundedRect(w: number, h: number, radius: number, arcSegments = 8): Polygon {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const hw = w / 2;
  const hh = h / 2;
  if (r < 0.01) {
    return [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ];
  }
  const corners = [
    { cx: hw - r, cy: -hh + r, from: -Math.PI / 2 },
    { cx: hw - r, cy: hh - r, from: 0 },
    { cx: -hw + r, cy: hh - r, from: Math.PI / 2 },
    { cx: -hw + r, cy: -hh + r, from: Math.PI },
  ];
  const pts: Polygon = [];
  for (const c of corners) {
    for (let i = 0; i <= arcSegments; i++) {
      const a = c.from + (i / arcSegments) * (Math.PI / 2);
      pts.push({ x: c.cx + Math.cos(a) * r, y: c.cy + Math.sin(a) * r });
    }
  }
  return clean(pts);
}

function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const side = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = side(c, d, a);
  const d2 = side(c, d, b);
  const d3 = side(a, b, c);
  const d4 = side(a, b, d);
  return d1 > 0 !== d2 > 0 && d3 > 0 !== d4 > 0 && d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0;
}

/** True when no two non-adjacent edges cross. O(n²); meant for tests and validation. */
export function isSimple(poly: Polygon): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsCross(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return false;
    }
  }
  return true;
}

/** Ramer–Douglas–Peucker on a closed ring. */
export function simplify(poly: Polygon, tolerance: number): Polygon {
  if (poly.length < 8) return poly;
  // Split the ring at two far-apart points so each half is an open polyline.
  let far = 0;
  let farDist = -1;
  for (let i = 1; i < poly.length; i++) {
    const d = Math.hypot(poly[i].x - poly[0].x, poly[i].y - poly[0].y);
    if (d > farDist) {
      farDist = d;
      far = i;
    }
  }
  const reduce = (pts: Pt[]): Pt[] => {
    if (pts.length < 3) return pts;
    let idx = 0;
    let worst = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = distToSegment(pts[i], pts[0], pts[pts.length - 1]);
      if (d > worst) {
        worst = d;
        idx = i;
      }
    }
    if (worst <= tolerance) return [pts[0], pts[pts.length - 1]];
    return [...reduce(pts.slice(0, idx + 1)).slice(0, -1), ...reduce(pts.slice(idx))];
  };
  const first = reduce(poly.slice(0, far + 1));
  const second = reduce([...poly.slice(far), poly[0]]);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

/** SVG path data for a polygon, flipped so +y points up. Used for shape icons. */
export function toSvgPath(poly: Polygon, box: number, pad = 2): string {
  const b = bounds(poly);
  const k = (box - pad * 2) / Math.max(b.w, b.h);
  return (
    poly
      .map((p, i) => {
        const x = box / 2 + (p.x - b.cx) * k;
        const y = box / 2 - (p.y - b.cy) * k;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`;
      })
      .join('') + 'Z'
  );
}
