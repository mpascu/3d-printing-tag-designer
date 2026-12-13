import type { Body, LabelModel } from '../model/build';

function normal(t: Float32Array, i: number): [number, number, number] {
  const ux = t[i + 3] - t[i];
  const uy = t[i + 4] - t[i + 1];
  const uz = t[i + 5] - t[i + 2];
  const vx = t[i + 6] - t[i];
  const vy = t[i + 7] - t[i + 1];
  const vz = t[i + 8] - t[i + 2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

export function triangleCount(bodies: Body[]): number {
  return bodies.reduce((sum, b) => sum + b.triangles.length / 9, 0);
}

/** Binary STL: compact, one anonymous solid. All bodies are written together. */
export function toBinaryStl(bodies: Body[], header = ''): Uint8Array<ArrayBuffer> {
  const count = triangleCount(bodies);
  const buffer = new ArrayBuffer(84 + count * 50);
  const view = new DataView(buffer);
  // The header must not start with "solid", or some readers treat the file as text.
  const title = header.replace(/^solid/i, 'model').slice(0, 80);
  for (let i = 0; i < title.length; i++) view.setUint8(i, title.charCodeAt(i) & 0x7f);
  view.setUint32(80, count, true);
  let offset = 84;
  for (const { triangles } of bodies) {
    for (let i = 0; i < triangles.length; i += 9) {
      const n = normal(triangles, i);
      for (let k = 0; k < 3; k++) view.setFloat32(offset + k * 4, n[k], true);
      for (let k = 0; k < 9; k++) view.setFloat32(offset + 12 + k * 4, triangles[i + k], true);
      offset += 50;
    }
  }
  return new Uint8Array(buffer);
}

/** Text STL with one named solid per body, so a slicer can colour them separately. */
export function toAsciiStl(bodies: Body[]): string {
  const num = (v: number) => (Object.is(v, -0) ? 0 : +v.toFixed(5)).toString();
  const parts: string[] = [];
  for (const { name, triangles } of bodies) {
    const lines = [`solid ${name}`];
    for (let i = 0; i < triangles.length; i += 9) {
      const n = normal(triangles, i);
      lines.push(`facet normal ${num(n[0])} ${num(n[1])} ${num(n[2])}`, 'outer loop');
      for (let v = 0; v < 3; v++) {
        lines.push(`vertex ${num(triangles[i + v * 3])} ${num(triangles[i + v * 3 + 1])} ${num(triangles[i + v * 3 + 2])}`);
      }
      lines.push('endloop', 'endfacet');
    }
    lines.push(`endsolid ${name}`);
    parts.push(lines.join('\n'));
  }
  return parts.join('\n') + '\n';
}

export interface StlFile {
  data: Uint8Array<ArrayBuffer> | string;
  bytes: number;
  triangles: number;
  format: 'binary' | 'text';
}

/**
 * Picks the format for a model. Inlaid text is a second material, so it goes
 * out as text STL with the plate and the lettering as separate named solids;
 * everything else is a single part and uses the smaller binary format.
 */
export function modelToStl(model: LabelModel, title = ''): StlFile {
  const triangles = triangleCount(model.bodies);
  if (model.bodies.length > 1 && model.separateText) {
    const data = toAsciiStl(model.bodies);
    return { data, bytes: data.length, triangles, format: 'text' };
  }
  const data = toBinaryStl(model.bodies, title);
  return { data, bytes: data.byteLength, triangles, format: 'binary' };
}
