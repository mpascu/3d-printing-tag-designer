import { ShapeUtils, Vector2 } from 'three';
import { orient, pointInPolygon, signedArea, type Polygon, type Region } from './polygon';

/**
 * Builds closed triangle meshes out of flat caps and vertical walls.
 *
 * Convention used throughout: material lies on the LEFT of a ring's direction
 * of travel. That makes outer rings counter-clockwise and holes clockwise, and
 * lets one wall routine serve both.
 */
export class Mesh {
  private data: number[] = [];

  get triangleCount(): number {
    return this.data.length / 9;
  }

  toArray(): Float32Array {
    return new Float32Array(this.data);
  }

  private tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) {
    this.data.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  }

  /** Flat face covering a region at height z, facing up or down. */
  cap(region: Region, z: number, up: boolean): this {
    const outer = region.outer.map((p) => new Vector2(p.x, p.y));
    const holes = region.holes.map((h) => h.map((p) => new Vector2(p.x, p.y)));
    const all = [...outer, ...holes.flat()];
    const faces = splitAtSkippedPoints(all, [outer, ...holes], ShapeUtils.triangulateShape(outer, holes));
    // The triangulator winds every triangle the same way, so decide the facing
    // once for the whole cap. Judging triangle by triangle would get zero-area
    // slivers wrong (their own winding is undefined) and leave their edges unmatched.
    let doubleArea = 0;
    for (const [i, j, k] of faces) {
      doubleArea += (all[j].x - all[i].x) * (all[k].y - all[i].y) - (all[j].y - all[i].y) * (all[k].x - all[i].x);
    }
    const keep = doubleArea > 0 === up;
    for (const [i, j, k] of faces) {
      const a = all[i];
      const b = keep ? all[j] : all[k];
      const c = keep ? all[k] : all[j];
      this.tri(a.x, a.y, z, b.x, b.y, z, c.x, c.y, z);
    }
    return this;
  }

  /** Vertical faces along a ring from z0 up to z1, facing away from the material. */
  wall(ring: Polygon, z0: number, z1: number): this {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      this.tri(a.x, a.y, z0, b.x, b.y, z0, b.x, b.y, z1);
      this.tri(a.x, a.y, z0, b.x, b.y, z1, a.x, a.y, z1);
    }
    return this;
  }

  /** A region extruded straight up from z0 to z1, closed top and bottom. */
  prism(region: Region, z0: number, z1: number): this {
    this.cap(region, z0, false).cap(region, z1, true).wall(region.outer, z0, z1);
    for (const hole of region.holes) this.wall(hole, z0, z1);
    return this;
  }

  /**
   * One pocketed face of a plate (top or bottom). `letters` are the regions
   * to sink inward from `faceZ` to `pocketZ`; `up` is true for the top face
   * (`pocketZ < faceZ`) and false for the bottom face (`pocketZ > faceZ`).
   * Letter counters (the middle of an "o") stay flush with `faceZ`.
   */
  private pocketFace(plate: Region, letters: Region[], faceZ: number, pocketZ: number, up: boolean) {
    const counters = letters.flatMap((l) => l.holes).map((h) => orient(h, true));
    const areas = counters.map((c) => Math.abs(signedArea(c)));
    // A glyph can sit inside another glyph's counter (the "a" inside "@"), and
    // artwork can ring the whole face, so that everything else, the mounting
    // hole included, sits inside its counter. Each belongs to the smallest
    // counter around it.
    const counterAround = (ring: Polygon) => {
      let found = -1;
      counters.forEach((c, i) => {
        if (pointInPolygon(ring[0], c) && (found === -1 || areas[i] < areas[found])) found = i;
      });
      return found;
    };
    const letterHome = letters.map((l) => counterAround(l.outer));
    const holeHome = plate.holes.map(counterAround);
    const lettersIn = (index: number) => letters.filter((_, i) => letterHome[i] === index).map((l) => orient(l.outer, false));
    const holesIn = (index: number) => plate.holes.filter((_, i) => holeHome[i] === index);
    const z0 = Math.min(faceZ, pocketZ);
    const z1 = Math.max(faceZ, pocketZ);

    this.cap({ outer: plate.outer, holes: [...holesIn(-1), ...lettersIn(-1)] }, faceZ, up);
    for (const letter of letters) {
      this.wall(orient(letter.outer, false), z0, z1);
      this.cap(letter, pocketZ, up);
    }
    counters.forEach((counter, index) => {
      this.wall(counter, z0, z1);
      this.cap({ outer: counter, holes: [...holesIn(index), ...lettersIn(index)] }, faceZ, up);
    });
  }

  /**
   * A plate with letter-shaped pockets cut into its top face, bottom face, or
   * both, as one closed mesh.
   */
  pocketedPlate(
    plate: Region,
    topLetters: Region[],
    topFloorZ: number,
    topZ: number,
    bottomLetters: Region[] = [],
    bottomCeilZ = 0,
  ): this {
    this.wall(plate.outer, 0, topZ);
    for (const hole of plate.holes) this.wall(hole, 0, topZ);

    if (topLetters.length > 0) this.pocketFace(plate, topLetters, topZ, topFloorZ, true);
    else this.cap(plate, topZ, true);

    if (bottomLetters.length > 0) this.pocketFace(plate, bottomLetters, 0, bottomCeilZ, false);
    else this.cap(plate, 0, false);

    return this;
  }
}

/**
 * When several ring points lie on one straight line (letter baselines, a
 * border's inner edge level with a corner), the triangulator may draw a single
 * long edge past the points in between. The walls still stop at every point,
 * so the cap and walls would no longer share edges. This finds such edges and
 * splits their triangles at the skipped points.
 */
function splitAtSkippedPoints(points: Vector2[], rings: Vector2[][], faces: number[][]): number[][] {
  const n = points.length;
  const id = (a: number, b: number) => (a < b ? a * n + b : b * n + a);

  const ringEdges = new Set<number>();
  let base = 0;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) ringEdges.add(id(base + i, base + ((i + 1) % ring.length)));
    base += ring.length;
  }
  const uses = new Map<number, number>();
  for (const f of faces) for (let e = 0; e < 3; e++) uses.set(id(f[e], f[(e + 1) % 3]), (uses.get(id(f[e], f[(e + 1) % 3])) ?? 0) + 1);

  /** Points strictly between a and b on the segment joining them, in order from a. */
  const between = (a: number, b: number): number[] => {
    const pa = points[a];
    const dx = points[b].x - pa.x;
    const dy = points[b].y - pa.y;
    const len2 = dx * dx + dy * dy;
    const found: { index: number; t: number }[] = [];
    for (let i = 0; i < n; i++) {
      if (i === a || i === b) continue;
      const px = points[i].x - pa.x;
      const py = points[i].y - pa.y;
      const t = (px * dx + py * dy) / len2;
      if (t <= 1e-9 || t >= 1 - 1e-9) continue;
      if (Math.abs(px * dy - py * dx) <= 1e-9 * len2) found.push({ index: i, t });
    }
    return found.sort((p, q) => p.t - q.t).map((p) => p.index);
  };

  const out: number[][] = [];
  const queue = [...faces];
  while (queue.length) {
    const f = queue.pop()!;
    let split = false;
    for (let e = 0; e < 3 && !split; e++) {
      const a = f[e];
      const b = f[(e + 1) % 3];
      const c = f[(e + 2) % 3];
      const edge = id(a, b);
      if (ringEdges.has(edge) || uses.get(edge) === 2) continue;
      const mid = between(a, b);
      if (mid.length === 0) continue;
      const chain = [a, ...mid, b];
      for (let i = 0; i + 1 < chain.length; i++) queue.push([chain[i], chain[i + 1], c]);
      split = true;
    }
    if (!split) out.push(f);
  }
  return out;
}

/** Mirrors a triangle list left-to-right, keeping faces pointing outward. */
export function mirrorX(triangles: Float32Array): Float32Array {
  const out = new Float32Array(triangles.length);
  for (let i = 0; i < triangles.length; i += 9) {
    for (const [from, to] of [
      [0, 0],
      [3, 6],
      [6, 3],
    ]) {
      out[i + to] = -triangles[i + from];
      out[i + to + 1] = triangles[i + from + 1];
      out[i + to + 2] = triangles[i + from + 2];
    }
  }
  return out;
}

/**
 * Counts edges that are not shared by exactly one triangle in each direction.
 * Zero means the mesh is closed and consistently oriented.
 */
export function countOpenEdges(triangles: Float32Array, precision = 1e4): number {
  const key = (i: number) =>
    `${Math.round(triangles[i] * precision)},${Math.round(triangles[i + 1] * precision)},${Math.round(triangles[i + 2] * precision)}`;
  const balance = new Map<string, number>();
  for (let t = 0; t < triangles.length; t += 9) {
    const v = [key(t), key(t + 3), key(t + 6)];
    for (let e = 0; e < 3; e++) {
      const a = v[e];
      const b = v[(e + 1) % 3];
      if (a === b) continue;
      const forward = a < b;
      const id = forward ? `${a}|${b}` : `${b}|${a}`;
      balance.set(id, (balance.get(id) ?? 0) + (forward ? 1 : -1));
    }
  }
  let open = 0;
  for (const value of balance.values()) if (value !== 0) open++;
  return open;
}
