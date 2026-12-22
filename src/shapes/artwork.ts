import { clipRegions, hugOutline, insetRegions, strokePaths, unionRegions } from '../geometry/boolean';
import type { HoleAnchor, TextArea } from '../geometry/fit';
import { bounds, orient, pointInPolygon, signedArea, type Polygon, type Pt, type Region } from '../geometry/polygon';
import { parseSvg } from './svg';
import type { ShapeDefinition } from './types';

/**
 * An artwork shape is a drawing raised on a plate cut to follow it. The
 * drawing comes from an SVG file:
 *
 *  - everything in the file is artwork, filled or stroked, except
 *  - a rectangle with id="text", which marks where the name goes, and
 *  - an optional closed shape with id="plate", which is used as the plate
 *    instead of one worked out from the artwork.
 *
 * To add a design, save its SVG in src/shapes/artwork, wrap it with
 * `artworkShape` in src/shapes/library/artwork.ts and list it in the registry.
 */
export interface ArtworkOptions {
  id: string;
  name: string;
  hint?: string;
  /** The SVG file's contents. */
  svg: string;
  /** Overall plate width in mm: slider limits and starting value. */
  size: { min: number; max: number; default: number };
  /** How far the plate reaches beyond the artwork, in the drawing's own units. */
  margin?: number;
  holeAnchors: HoleAnchor[];
  defaultHole?: ShapeDefinition['defaultHole'];
  defaultColours?: ShapeDefinition['defaultColours'];
  /** 'custom' for shapes added while the app is running. */
  group?: 'artwork' | 'custom';
}

/** Artwork that arrives from outside the app, with what is needed to make a shape of it. */
export interface ArtworkRecord {
  id: string;
  svg: string;
  name: string;
  /** Overall plate width in mm. */
  size: { min: number; max: number; default: number };
  holeAnchors: HoleAnchor[];
}

export const MAX_ARTWORK_BYTES = 200 * 1024;
/** Points in the drawing once its curves are flattened. */
export const MAX_ARTWORK_POINTS = 50_000;

export type ArtworkProblem = 'too-large' | 'empty' | 'no-plate' | 'too-detailed';
export type ArtworkCheck = { ok: true } | { ok: false; problem: ArtworkProblem; message: string };

class ArtworkError extends Error {
  constructor(
    readonly problem: ArtworkProblem,
    message: string,
  ) {
    super(message);
  }
}

/** The drawing at its own scale, y up, centred on the plate. */
interface UnitArtwork {
  plate: Polygon;
  regions: Region[];
  text: TextArea | null;
  width: number;
  /** Narrowest line in the drawing, or Infinity when it has none. */
  thinnest: number;
}

const ARTWORK_INSET = 0.25; // artwork stops this far short of the plate edge, drawing units
const DEFAULT_MARGIN = 1;
export const NO_PLATE = 'A plate could not be worked out for this SVG.';

function readArtwork(svg: string, margin: number, maxPoints = Infinity): UnitArtwork {
  const doc = parseSvg(svg);
  // Counted before any merging, so an over-detailed drawing is turned away cheaply.
  const points = doc.items.reduce((sum, item) => sum + item.paths.reduce((n, path) => n + path.points.length, 0), 0);
  if (points > maxPoints) throw new ArtworkError('too-detailed', 'This artwork is too detailed to use.');
  const up = (p: Pt): Pt => ({ x: p.x, y: -p.y });
  let textBox: Pt[] | null = null;
  let drawnPlate: Polygon | null = null;
  let thinnest = Infinity;
  const rings: Polygon[] = [];

  for (const item of doc.items) {
    const paths = item.paths.map((path) => ({ points: path.points.map(up), closed: path.closed }));
    if (item.id === 'text') {
      textBox = paths.flatMap((path) => path.points);
      continue;
    }
    if (item.id === 'plate') {
      drawnPlate = paths[0]?.points ?? null;
      continue;
    }
    // Each element is merged on its own first: files mix clockwise and
    // counter-clockwise shapes, which would otherwise cancel where they overlap.
    const keep = (regions: Region[]) => regions.forEach((region) => rings.push(region.outer, ...region.holes));
    if (item.fill) keep(unionRegions(paths.filter((path) => path.points.length >= 3).map((path) => path.points), item.evenOdd));
    if (item.strokeWidth > 0) {
      keep(unionRegions(strokePaths(paths, item.strokeWidth)));
      thinnest = Math.min(thinnest, item.strokeWidth);
    }
  }
  if (rings.length === 0) throw new ArtworkError('empty', 'This SVG has no artwork in it.');

  const found = drawnPlate ?? hugOutline(rings.filter((ring) => signedArea(ring) > 0), margin);
  if (!found || found.length < 3) throw new ArtworkError('no-plate', NO_PLATE);
  const plate = orient(found, true);
  const b = bounds(plate);
  const centre = (p: Pt): Pt => ({ x: p.x - b.cx, y: p.y - b.cy });
  const moved = (ring: Polygon) => ring.map(centre);

  const regions = clipRegions(rings, insetRegions(plate, ARTWORK_INSET)).map((region) => ({ outer: moved(region.outer), holes: region.holes.map(moved) }));
  let text: TextArea | null = null;
  if (textBox) {
    const t = bounds(textBox.map(centre));
    text = { cx: t.cx, cy: t.cy, w: t.w, h: t.h };
  }
  return { plate: moved(plate), regions, text, width: b.w, thinnest };
}

// The drawing that last passed checkArtwork, so the shape made from it next does not read it again.
let checked: { svg: string; margin: number; unit: UnitArtwork } | null = null;

/**
 * Whether an SVG from outside the app can be made into a shape: small enough,
 * something to draw, a plate to cut, and not too detailed. Anything that takes
 * artwork from a file, a user or a model should ask this first.
 */
export function checkArtwork(svg: unknown, margin = DEFAULT_MARGIN): ArtworkCheck {
  if (typeof svg !== 'string') return { ok: false, problem: 'empty', message: 'This SVG has no artwork in it.' };
  if (checked?.svg === svg && checked.margin === margin) return { ok: true };
  if (svg.length > MAX_ARTWORK_BYTES || new TextEncoder().encode(svg).length > MAX_ARTWORK_BYTES) {
    return { ok: false, problem: 'too-large', message: `This artwork is too large to use (the limit is ${MAX_ARTWORK_BYTES / 1024} KB).` };
  }
  try {
    checked = { svg, margin, unit: readArtwork(svg, margin, MAX_ARTWORK_POINTS) };
    return { ok: true };
  } catch (err) {
    if (err instanceof ArtworkError) return { ok: false, problem: err.problem, message: err.message };
    return { ok: false, problem: 'no-plate', message: NO_PLATE };
  }
}

/**
 * Where a drawing's marked name area sits: 'inside' when the whole rectangle
 * is on the plate, 'outside' when any of it hangs over the edge, and 'none'
 * when the drawing marks no name area or cannot be read.
 */
export function artworkTextSlot(svg: string, margin = DEFAULT_MARGIN): 'inside' | 'outside' | 'none' {
  let unit: UnitArtwork;
  try {
    unit = readArtwork(svg, margin, MAX_ARTWORK_POINTS);
  } catch {
    return 'none';
  }
  const t = unit.text;
  if (!t || t.w <= 0 || t.h <= 0) return 'none';
  // Corners, edge midpoints and quarter points: enough to catch a plate that dips into the rectangle.
  const steps = [-0.5, -0.25, 0, 0.25, 0.5];
  for (const fx of steps) {
    for (const fy of steps) {
      if (Math.abs(fx) !== 0.5 && Math.abs(fy) !== 0.5 && (fx !== 0 || fy !== 0)) continue;
      if (!pointInPolygon({ x: t.cx + fx * t.w, y: t.cy + fy * t.h }, unit.plate)) return 'outside';
    }
  }
  return 'inside';
}

const ANCHORS: readonly HoleAnchor[] = ['top', 'bottom', 'left', 'right'];
const WIDTH = { min: 10, max: 300 };
const DEFAULT_SIZE = { min: 30, max: 150, default: 80 };

/** A short, stable name for a drawing, for artwork that arrives without an id. */
export function artworkId(svg: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < svg.length; i++) {
    const c = svg.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(16).padStart(8, '0') + (a >>> 0).toString(16).padStart(8, '0');
}

/**
 * Tidies an artwork record from outside the app: fills in what is missing and
 * keeps sizes within reason. Null when there is no drawing in it at all. The
 * drawing itself still has to pass `checkArtwork`.
 */
export function cleanArtworkRecord(input: unknown): ArtworkRecord | null {
  if (typeof input !== 'object' || input === null) return null;
  const { id, svg, name, size, holeAnchors } = input as Record<string, unknown>;
  if (typeof svg !== 'string') return null;

  const sizeIn = (typeof size === 'object' && size !== null ? size : {}) as Record<string, unknown>;
  const width = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(WIDTH.max, Math.max(WIDTH.min, value)) : fallback;
  const min = width(sizeIn.min, DEFAULT_SIZE.min);
  const max = Math.max(min, width(sizeIn.max, DEFAULT_SIZE.max));
  const anchors = Array.isArray(holeAnchors) ? ANCHORS.filter((anchor) => holeAnchors.includes(anchor)) : ['top' as const];

  return {
    id: typeof id === 'string' && /^[\w-]{1,64}$/.test(id) ? id : artworkId(svg),
    svg,
    name: (typeof name === 'string' && name.trim().slice(0, 60)) || 'Custom shape',
    size: { min, max, default: Math.min(max, Math.max(min, width(sizeIn.default, DEFAULT_SIZE.default))) },
    holeAnchors: anchors,
  };
}

export function artworkShape(options: ArtworkOptions): ShapeDefinition {
  let unit: UnitArtwork | null = null;
  const margin = options.margin ?? DEFAULT_MARGIN;
  const read = () => (unit ??= checked?.svg === options.svg && checked.margin === margin ? checked.unit : readArtwork(options.svg, margin));
  const scaled = (ring: Polygon, k: number) => ring.map((p) => ({ x: p.x * k, y: p.y * k }));

  // The same size is asked for over and over while a name is being typed.
  let last: { size: number; regions: Region[] } | null = null;

  return {
    id: options.id,
    name: options.name,
    group: options.group ?? 'artwork',
    hint: options.hint,
    params: [{ key: 'size', label: 'Width', step: 1, ...options.size }],
    outline: ({ size }) => {
      const u = read();
      return scaled(u.plate, size / u.width);
    },
    artwork: ({ size }) => {
      const u = read();
      const k = size / u.width;
      if (last?.size !== size) {
        last = { size, regions: u.regions.map((region) => ({ outer: scaled(region.outer, k), holes: region.holes.map((hole) => scaled(hole, k)) })) };
      }
      return { regions: last.regions, thinnest: u.thinnest * k };
    },
    textArea: ({ params }) => {
      const u = read();
      const k = params.size / u.width;
      return u.text && { cx: u.text.cx * k, cy: u.text.cy * k, w: u.text.w * k, h: u.text.h * k };
    },
    holeAnchors: options.holeAnchors,
    defaultHole: options.defaultHole,
    defaultColours: options.defaultColours,
    border: false,
  };
}
