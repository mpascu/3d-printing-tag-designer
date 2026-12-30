import type { Typeface } from '../fonts/typeface';
import { bounds, circlePolygon, simplify, type Polygon, type Region } from '../geometry/polygon';
import { artworkId } from '../shapes/artwork';
import { customShapeId, defaultParams, getShape, hasShape, registerArtwork, unregisterArtwork } from '../shapes/registry';
import { frameOf, placeText, withoutBase } from './build';
import type { DesignDocument } from './document';
import type { LabelSpec } from './spec';

/**
 * A design seen from above, as outlines: what a small picture of it is drawn
 * from. The outlines are the ones the model is built with, in millimetres with
 * y down, so the picture shows the real shape and the real lettering. It holds
 * numbers and path commands only, never the artwork's own markup.
 */
export interface FlatDesign {
  /** Left, top, width and height. */
  box: [number, number, number, number];
  /** The plate with its hole, or null when the design has none. */
  plate: string | null;
  /** The raised border, when there is one. */
  border: string | null;
  /** The border is made in the text's colour. */
  borderInText: boolean;
  /** Drawing and lettering. */
  art: string;
  /** The lettering is cut into the plate rather than standing on it. */
  engraved: boolean;
}

/** Half a tenth of a millimetre: too small to see in a picture a few centimetres wide. */
const TOLERANCE = 0.05;
const round = (v: number) => Math.round(v * 10) / 10;

const ringPath = (ring: Polygon): string =>
  simplify(ring, TOLERANCE)
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${round(p.x)} ${round(-p.y)}`)
    .join('') + 'Z';
const regionPath = (region: Region): string => [region.outer, ...region.holes].map(ringPath).join('');

/** Outlines of a design whose shape the registry knows. Without a font the lettering is left out. */
export function flatSpec(design: LabelSpec, font: Typeface | null): FlatDesign {
  const spec = design.base ? design : withoutBase(design);
  const frame = frameOf(spec, font);
  const { x, y } = frame.shift;
  const move = (ring: Polygon) => (x || y ? ring.map((p) => ({ x: p.x + x, y: p.y + y })) : ring);
  const drawing = getShape(spec.shape.id).artwork?.(spec.shape.params).regions ?? [];
  const letters = font && spec.text.content.trim() ? (placeText(spec, frame, font, spec.text.content)?.letters ?? []) : [];
  const b = bounds(frame.outline);
  const bare = !spec.base && drawing.length === 0 && letters.length === 0 && !frame.hasBorder;
  return {
    box: [round(b.minX), round(-b.maxY), round(b.w), round(b.h)],
    plate: spec.base ? ringPath(frame.outline) + (frame.hole ? ringPath(circlePolygon(frame.hole.x, frame.hole.y, frame.hole.r, 24)) : '') : null,
    border: frame.hasBorder ? ringPath(frame.outline) + ringPath(frame.inner) : null,
    borderInText: spec.border.matchTextColour,
    art: bare ? ringPath(frame.outline) : [...drawing.map((r) => regionPath({ outer: move(r.outer), holes: r.holes.map(move) })), ...letters.map(regionPath)].join(''),
    engraved: spec.text.mode === 'engraved',
  };
}

/**
 * The same for a design that brings its own artwork, which is known only while
 * the outlines are worked out. It is filed under a name taken from the drawing:
 * two designs can give different drawings the same id.
 */
export function flatDesign(design: Pick<DesignDocument, 'spec' | 'artwork'>, font: Typeface | null): FlatDesign {
  if (!design.artwork) return flatSpec(design.spec, font);
  const record = { ...design.artwork, id: `flat-${artworkId(design.artwork.svg)}` };
  const known = hasShape(customShapeId(record.id));
  const id = registerArtwork(record, { listed: false });
  try {
    return flatSpec({ ...design.spec, shape: { id, params: { ...defaultParams(id), ...design.spec.shape.params } } }, font);
  } finally {
    if (!known) unregisterArtwork(id);
  }
}
