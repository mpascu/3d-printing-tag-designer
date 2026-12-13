import type { Pt } from '../geometry/polygon';

/**
 * A small SVG reader for artwork files. It understands the drawing elements
 * (path, rect, circle, ellipse, line, polyline, polygon) inside groups, with
 * `transform`, `fill`, `stroke` and `stroke-width` attributes. It does not
 * handle CSS, gradients, clipping, `<use>` or `<text>`: convert those to
 * plain paths in the drawing program first.
 */
export interface SvgPath {
  points: Pt[];
  closed: boolean;
}

export interface SvgItem {
  id: string | null;
  /** Sub-paths in SVG user units (y down), with transforms applied. */
  paths: SvgPath[];
  /** False when the element is drawn as a line only (fill="none"). */
  fill: boolean;
  /** True for fill-rule="evenodd": overlapping sub-paths cut holes whichever way they are drawn. */
  evenOdd: boolean;
  /** Line width in user units after transforms; 0 when there is no stroke. */
  strokeWidth: number;
}

export interface SvgDoc {
  viewBox: { x: number; y: number; w: number; h: number };
  items: SvgItem[];
}

/** Row-major 2×3 affine matrix: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m: Matrix, p: Pt): Pt => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
const numbers = (text: string): number[] => (text.match(NUMBER) ?? []).map(Number);

function parseTransform(text: string | undefined): Matrix {
  let m = IDENTITY;
  if (!text) return m;
  for (const [, name, args] of text.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = numbers(args);
    if (name === 'matrix' && v.length === 6) m = multiply(m, v as Matrix);
    else if (name === 'translate') m = multiply(m, [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0]);
    else if (name === 'scale') m = multiply(m, [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0]);
    else if (name === 'rotate') {
      const a = ((v[0] ?? 0) * Math.PI) / 180;
      const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
      m = multiply(m, [1, 0, 0, 1, cx, cy]);
      m = multiply(m, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]);
      m = multiply(m, [1, 0, 0, 1, -cx, -cy]);
    }
  }
  return m;
}

const CURVE_STEPS = 16;

function cubicTo(out: Pt[], p0: Pt, c1: Pt, c2: Pt, p1: Pt) {
  for (let i = 1; i <= CURVE_STEPS; i++) {
    const t = i / CURVE_STEPS;
    const u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x,
      y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y,
    });
  }
}

function quadTo(out: Pt[], p0: Pt, c: Pt, p1: Pt) {
  for (let i = 1; i <= CURVE_STEPS; i++) {
    const t = i / CURVE_STEPS;
    const u = 1 - t;
    out.push({ x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y });
  }
}

/** An elliptical arc, by the endpoint-to-centre conversion in the SVG specification. */
function arcTo(out: Pt[], p0: Pt, rx: number, ry: number, rotation: number, large: boolean, sweep: boolean, p1: Pt) {
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (rx === 0 || ry === 0 || (p0.x === p1.x && p0.y === p1.y)) {
    out.push(p1);
    return;
  }
  const phi = (rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  const dx = (p0.x - p1.x) / 2;
  const dy = (p0.y - p1.y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (k * rx * y1) / ry;
  const cyp = (-k * ry * x1) / rx;
  const cx = cos * cxp - sin * cyp + (p0.x + p1.x) / 2;
  const cy = sin * cxp + cos * cyp + (p0.y + p1.y) / 2;
  const a0 = Math.atan2((y1 - cyp) / ry, (x1 - cxp) / rx);
  let da = Math.atan2((-y1 - cyp) / ry, (-x1 - cxp) / rx) - a0;
  if (sweep && da < 0) da += Math.PI * 2;
  if (!sweep && da > 0) da -= Math.PI * 2;
  const steps = Math.max(4, Math.ceil((Math.abs(da) / (Math.PI * 2)) * 64));
  for (let i = 1; i < steps; i++) {
    const a = a0 + (da * i) / steps;
    const [ex, ey] = [rx * Math.cos(a), ry * Math.sin(a)];
    out.push({ x: cos * ex - sin * ey + cx, y: sin * ex + cos * ey + cy });
  }
  out.push(p1);
}

const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

function parsePathData(d: string): SvgPath[] {
  const paths: SvgPath[] = [];
  let current: Pt[] = [];
  let pos: Pt = { x: 0, y: 0 };
  let start: Pt = pos;
  let lastControl: Pt | null = null;
  let lastKind = '';
  const flush = (closed: boolean) => {
    if (current.length >= 2) paths.push({ points: current, closed });
    current = [];
  };

  for (const [, letter, rest] of d.matchAll(/([MmLlHhVvCcSsQqTtAaZz])([^MmLlHhVvCcSsQqTtAaZz]*)/g)) {
    const kind = letter.toLowerCase();
    const relative = letter === kind;
    if (kind === 'z') {
      flush(true);
      pos = start;
      current = [];
      lastKind = 'z';
      continue;
    }
    // Arc flags may be written without separators ("a5 5 0 01 10 0"), so they are read one digit at a time.
    const values = kind === 'a' ? arcNumbers(rest) : numbers(rest);
    const count = ARGS[kind];
    for (let i = 0; i + count <= values.length; i += count) {
      const v = values.slice(i, i + count);
      const at = (x: number, y: number): Pt => (relative ? { x: pos.x + x, y: pos.y + y } : { x, y });
      let step = kind;
      if (kind === 'm' && i > 0) step = 'l'; // extra pairs after a move are lines
      if (step === 'm') {
        flush(false);
        pos = at(v[0], v[1]);
        start = pos;
        current = [pos];
      } else {
        if (current.length === 0) current = [pos];
        if (step === 'l') pos = at(v[0], v[1]);
        else if (step === 'h') pos = { x: relative ? pos.x + v[0] : v[0], y: pos.y };
        else if (step === 'v') pos = { x: pos.x, y: relative ? pos.y + v[0] : v[0] };
        if (step === 'l' || step === 'h' || step === 'v') current.push(pos);
        else if (step === 'c' || step === 's') {
          const smooth = step === 's';
          const c1: Pt = smooth ? (lastControl && 'cs'.includes(lastKind) ? { x: 2 * pos.x - lastControl.x, y: 2 * pos.y - lastControl.y } : pos) : at(v[0], v[1]);
          const o = smooth ? 0 : 2;
          const c2 = at(v[o], v[o + 1]);
          const end = at(v[o + 2], v[o + 3]);
          cubicTo(current, pos, c1, c2, end);
          lastControl = c2;
          pos = end;
        } else if (step === 'q' || step === 't') {
          const smooth = step === 't';
          const c: Pt = smooth ? (lastControl && 'qt'.includes(lastKind) ? { x: 2 * pos.x - lastControl.x, y: 2 * pos.y - lastControl.y } : pos) : at(v[0], v[1]);
          const end = smooth ? at(v[0], v[1]) : at(v[2], v[3]);
          quadTo(current, pos, c, end);
          lastControl = c;
          pos = end;
        } else if (step === 'a') {
          const end = at(v[5], v[6]);
          arcTo(current, pos, v[0], v[1], v[2], v[3] !== 0, v[4] !== 0, end);
          pos = end;
        }
      }
      lastKind = step;
    }
  }
  flush(false);
  return paths;
}

function arcNumbers(text: string): number[] {
  const out: number[] = [];
  let rest = text;
  const take = (pattern: RegExp) => {
    const match = rest.match(pattern);
    if (!match) return false;
    out.push(Number(match[1]));
    rest = rest.slice(match[0].length);
    return true;
  };
  const number = /^[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/;
  const flag = /^[\s,]*([01])/;
  for (;;) {
    if (!take(number) || !take(number) || !take(number) || !take(flag) || !take(flag) || !take(number) || !take(number)) break;
  }
  return out;
}

type Attrs = Record<string, string>;

function parseAttrs(text: string): Attrs {
  const attrs: Attrs = {};
  for (const [, name, , value] of text.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/gs)) attrs[name] = value;
  // Drawing programs often put paint in a style attribute instead.
  for (const part of (attrs.style ?? '').split(';')) {
    const [name, value] = part.split(':').map((s) => s.trim());
    if (name && value) attrs[name] = value;
  }
  return attrs;
}

const num = (attrs: Attrs, key: string, fallback = 0): number => {
  const n = parseFloat(attrs[key] ?? '');
  return Number.isFinite(n) ? n : fallback;
};

function ellipsePath(cx: number, cy: number, rx: number, ry: number): SvgPath {
  const steps = 64;
  return {
    points: Array.from({ length: steps }, (_, i) => {
      const a = (i / steps) * Math.PI * 2;
      return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry };
    }),
    closed: true,
  };
}

function shapePaths(tag: string, a: Attrs): SvgPath[] {
  switch (tag) {
    case 'path':
      return parsePathData(a.d ?? '');
    case 'rect': {
      const [x, y, w, h] = [num(a, 'x'), num(a, 'y'), num(a, 'width'), num(a, 'height')];
      if (w <= 0 || h <= 0) return [];
      const rx = Math.min(num(a, 'rx', num(a, 'ry')), w / 2);
      const ry = Math.min(num(a, 'ry', rx), h / 2);
      if (rx <= 0 || ry <= 0) {
        return [{ points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], closed: true }];
      }
      return parsePathData(
        `M${x + rx} ${y} H${x + w - rx} A${rx} ${ry} 0 0 1 ${x + w} ${y + ry} V${y + h - ry} A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h} ` +
          `H${x + rx} A${rx} ${ry} 0 0 1 ${x} ${y + h - ry} V${y + ry} A${rx} ${ry} 0 0 1 ${x + rx} ${y} Z`,
      );
    }
    case 'circle':
      return num(a, 'r') > 0 ? [ellipsePath(num(a, 'cx'), num(a, 'cy'), num(a, 'r'), num(a, 'r'))] : [];
    case 'ellipse':
      return num(a, 'rx') > 0 && num(a, 'ry') > 0 ? [ellipsePath(num(a, 'cx'), num(a, 'cy'), num(a, 'rx'), num(a, 'ry'))] : [];
    case 'line':
      return [{ points: [{ x: num(a, 'x1'), y: num(a, 'y1') }, { x: num(a, 'x2'), y: num(a, 'y2') }], closed: false }];
    case 'polyline':
    case 'polygon': {
      const v = numbers(a.points ?? '');
      const points: Pt[] = [];
      for (let i = 0; i + 1 < v.length; i += 2) points.push({ x: v[i], y: v[i + 1] });
      return points.length >= 2 ? [{ points, closed: tag === 'polygon' }] : [];
    }
    default:
      return [];
  }
}

interface Paint {
  matrix: Matrix;
  fill: string;
  fillRule: string;
  stroke: string;
  strokeWidth: number;
}

const DRAWN = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
/** Containers whose contents are definitions or not geometry, and are skipped whole. */
const SKIPPED = new Set(['defs', 'clipPath', 'mask', 'pattern', 'symbol', 'marker', 'text', 'style', 'title', 'desc', 'metadata', 'script', 'foreignObject']);

export function parseSvg(source: string): SvgDoc {
  const text = source.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '');
  const doc: SvgDoc = { viewBox: { x: 0, y: 0, w: 0, h: 0 }, items: [] };
  const stack: Paint[] = [{ matrix: IDENTITY, fill: 'black', fillRule: 'nonzero', stroke: 'none', strokeWidth: 1 }];
  let skipDepth = 0;

  for (const [, closing, tag, attrText, selfClosing] of text.matchAll(/<(\/?)([\w:-]+)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g)) {
    if (skipDepth > 0) {
      if (closing) skipDepth--;
      else if (!selfClosing) skipDepth++;
      continue;
    }
    if (closing) {
      if (tag === 'g' || tag === 'svg') stack.pop();
      continue;
    }
    if (SKIPPED.has(tag)) {
      if (!selfClosing) skipDepth = 1;
      continue;
    }
    const attrs = parseAttrs(attrText);
    const parent = stack[stack.length - 1] ?? stack[0];
    const paint: Paint = {
      matrix: multiply(parent.matrix, parseTransform(attrs.transform)),
      fill: attrs.fill ?? parent.fill,
      fillRule: attrs['fill-rule'] ?? parent.fillRule,
      stroke: attrs.stroke ?? parent.stroke,
      strokeWidth: 'stroke-width' in attrs ? num(attrs, 'stroke-width', parent.strokeWidth) : parent.strokeWidth,
    };

    if (tag === 'svg') {
      const v = numbers(attrs.viewBox ?? '');
      if (v.length === 4) doc.viewBox = { x: v[0], y: v[1], w: v[2], h: v[3] };
      else doc.viewBox = { x: 0, y: 0, w: num(attrs, 'width'), h: num(attrs, 'height') };
      if (!selfClosing) stack.push(paint);
    } else if (tag === 'g') {
      if (!selfClosing) stack.push(paint);
    } else if (DRAWN.has(tag)) {
      const m = paint.matrix;
      const paths = shapePaths(tag, attrs).map((p) => ({ points: p.points.map((pt) => apply(m, pt)), closed: p.closed }));
      if (paths.length === 0) continue;
      // A stroke scales with the drawing; for uneven scaling this is the average.
      const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
      doc.items.push({
        id: attrs.id ?? null,
        paths,
        fill: paint.fill !== 'none',
        evenOdd: paint.fillRule === 'evenodd',
        strokeWidth: paint.stroke === 'none' ? 0 : paint.strokeWidth * scale,
      });
    }
    // Any other element (a link wrapper, say) is transparent: its children are read as if it were not there.
  }
  return doc;
}
