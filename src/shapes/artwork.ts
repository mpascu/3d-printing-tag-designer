import { clipRegions, hugOutline, insetRegions, strokePaths, unionRegions } from '../geometry/boolean';
import type { HoleAnchor, TextArea } from '../geometry/fit';
import { bounds, orient, signedArea, type Polygon, type Pt, type Region } from '../geometry/polygon';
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

function readArtwork(svg: string, margin: number): UnitArtwork {
  const doc = parseSvg(svg);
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
  if (rings.length === 0) throw new Error('This SVG has no artwork in it.');

  const found = drawnPlate ?? hugOutline(rings.filter((ring) => signedArea(ring) > 0), margin);
  if (!found || found.length < 3) throw new Error('A plate could not be worked out for this SVG.');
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

export function artworkShape(options: ArtworkOptions): ShapeDefinition {
  let unit: UnitArtwork | null = null;
  const read = () => (unit ??= readArtwork(options.svg, options.margin ?? 1));
  const scaled = (ring: Polygon, k: number) => ring.map((p) => ({ x: p.x * k, y: p.y * k }));

  // The same size is asked for over and over while a name is being typed.
  let last: { size: number; regions: Region[] } | null = null;

  return {
    id: options.id,
    name: options.name,
    group: 'artwork',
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
