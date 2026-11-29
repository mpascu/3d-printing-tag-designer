import { textContours, type Typeface } from '../fonts/typeface';
import { insetPolygon, unionRegions } from '../geometry/boolean';
import { findHoleCenter, largestInscribedRect, type HoleAnchor, type TextArea } from '../geometry/fit';
import { layoutLines, type LineBox } from '../geometry/layout';
import { bounds, circlePolygon, orient, type Circle, type Polygon, type Region } from '../geometry/polygon';
import { Mesh, mirrorX } from '../geometry/solid';
import { getShape, outlineOf } from '../shapes/registry';
import type { LabelSpec } from './spec';
import { parseLines } from './text';

/** A printable solid: a flat list of triangles, nine numbers each, in mm, z up. */
export interface Body {
  name: 'plate' | 'text';
  triangles: Float32Array;
}

export interface LabelModel {
  bodies: Body[];
  /** True when the text is a second material (inlay) and should export as its own solid. */
  separateText: boolean;
  /** Preview-only faces (the tinted floor of engraved text). Never exported. */
  overlay: Float32Array | null;
  size: { x: number; y: number; z: number };
  /** Text size actually used, in mm, or null when there is no text. */
  textSize: number | null;
  /** True when the text was shrunk below the requested size to fit. */
  textShrunk: boolean;
  warnings: string[];
}

export interface BuildOptions {
  /** Use this text instead of the spec's (batch export). */
  text?: string;
  /** Cap on the text scale (batch export keeps all labels the same size). */
  maxTextScale?: number;
}

const HOLE_EDGE_GAP = 2; // material between a hole and the edge, mm
const HOLE_TEXT_GAP = 1; // clear space between a hole and text, mm
const PAD_Y = 1; // minimum space above and below text, mm
const MIN_FLOOR = 0.4; // plate left under engraved or inlaid text, mm
const SINK = 0.2; // how far raised parts reach into the plate so they fuse
const LINE_GAP = 0.25; // gap between lines, as a fraction of the text size
const TYPICAL_TEXT_ASPECT = 3; // a short word or two is about three times wider than tall

/**
 * The plate a label is built on: its outline, hole, and where text goes.
 * For most shapes this does not depend on the text; for shapes that wrap the
 * text it does, and then it also carries the lettering already in place.
 */
export interface Frame {
  outline: Polygon;
  /** Outline moved inward by the border, or the outline itself. */
  inner: Polygon;
  hasBorder: boolean;
  hole: Circle | null;
  /** The plate's footprint, with the mounting hole cut out. */
  face: Region;
  /** Where text may go. Null for text-wrapping shapes and when nothing fits. */
  area: TextArea | null;
  /** Lettering already laid out, for shapes that wrap the text. */
  letters: Region[] | null;
  warnings: string[];
}

interface PlacedText {
  scale: number;
  letters: Region[];
}

const holeRing = (hole: Circle) => orient(circlePolygon(hole.x, hole.y, hole.r, 40), false);

/**
 * Sets text into an area, shrinking it to fit. With no area the text is set
 * at full size around the origin, for shapes that are drawn around it.
 */
function setText(spec: LabelSpec, font: Typeface, text: string, area: TextArea | null, maxScale?: number): PlacedText | null {
  const lines = parseLines(text)
    .map((line) => textContours(font, line.text, spec.text.size * line.scale))
    .filter((contours) => contours.length > 0);
  if (lines.length === 0) return null;

  const boxes: LineBox[] = lines.map((contours) => {
    const b = bounds(contours.flat());
    return { minX: b.minX, minY: b.minY, w: b.w, h: b.h };
  });
  const gap = spec.text.size * LINE_GAP;
  const free = area === null;
  const block = {
    cx: 0,
    cy: 0,
    w: Math.max(...boxes.map((box) => box.w)),
    h: boxes.reduce((sum, box) => sum + box.h, 0) + gap * (boxes.length - 1),
  };
  const layout = layoutLines({
    lines: boxes,
    gap,
    area: area ?? block,
    padX: free ? 0 : spec.text.padding,
    padY: free ? 0 : PAD_Y,
    align: spec.text.align,
    offsetY: free ? 0 : spec.text.offsetY,
    maxScale: free ? undefined : maxScale,
  });
  if (!layout) return null;

  const moved = lines.flatMap((contours, i) => {
    const { dx, dy } = layout.offsets[i];
    return contours.map((ring) => ring.map((p) => ({ x: p.x * layout.scale + dx, y: p.y * layout.scale + dy })));
  });
  // Fuse overlapping strokes and touching letters into clean outlines.
  const letters = unionRegions(moved);
  return letters.length ? { scale: layout.scale, letters } : null;
}

function fixedFrame(spec: LabelSpec): Frame {
  const def = getShape(spec.shape.id);
  const params = spec.shape.params;
  const warnings: string[] = [];
  const outline = outlineOf(spec.shape.id, params);

  let inner = outline;
  let hasBorder = false;
  if (spec.border.enabled && def.border !== false) {
    const tidy = insetPolygon(outline, spec.border.width);
    if (tidy) {
      inner = tidy;
      hasBorder = true;
    } else {
      warnings.push('The border is too wide for this shape, so it was left off.');
    }
  }

  let hole: Circle | null = null;
  let anchor: HoleAnchor | null = null;
  if (spec.hole.enabled && def.holeAnchors.length > 0) {
    anchor = def.holeAnchors.includes(spec.hole.anchor) ? spec.hole.anchor : def.holeAnchors[0];
    const r = spec.hole.diameter / 2;
    const centre = findHoleCenter(inner, anchor, r, HOLE_EDGE_GAP);
    if (centre) hole = { ...centre, r };
    else warnings.push('There is no room for a hole of this size, so it was left off.');
  }

  const innerBounds = bounds(inner);
  const keepOut = hole ? { ...hole, r: hole.r + HOLE_TEXT_GAP } : null;
  const area =
    def.textArea?.({ params, inner, innerBounds, hole: keepOut, holeAnchor: hole ? anchor : null }) ??
    largestInscribedRect(inner, keepOut ? [keepOut] : [], { aspect: TYPICAL_TEXT_ASPECT, padX: spec.text.padding, padY: PAD_Y });

  return { outline, inner, hasBorder, hole, face: { outer: outline, holes: hole ? [holeRing(hole)] : [] }, area, letters: null, warnings };
}

/** A frame drawn around the text, for shapes with a `wrap` function. */
function wrappedFrame(spec: LabelSpec, font: Typeface | null, text: string): Frame {
  const def = getShape(spec.shape.id);
  const standIn = (warnings: string[]): Frame => {
    const outline = outlineOf(spec.shape.id, spec.shape.params);
    return { outline, inner: outline, hasBorder: false, hole: null, face: { outer: outline, holes: [] }, area: null, letters: null, warnings };
  };
  if (!font) return standIn([]);
  const placed = setText(spec, font, text, null);
  if (!placed) return standIn(['Type some text to give this tag its shape.']);

  const borderWidth = spec.border.enabled && def.border !== false ? spec.border.width : 0;
  const wantsHole = spec.hole.enabled && def.holeAnchors.length > 0;
  const anchor = def.holeAnchors.includes(spec.hole.anchor) ? spec.hole.anchor : def.holeAnchors[0];
  const r = spec.hole.diameter / 2;
  const wrapped = def.wrap!({
    params: spec.shape.params,
    ink: placed.letters.map((letter) => letter.outer),
    borderWidth,
    hole: wantsHole ? { anchor, r, rim: HOLE_EDGE_GAP + borderWidth } : null,
  });
  if (!wrapped) return standIn(['This text could not be outlined.']);

  // Centre the finished tag, loop included, on the origin.
  const b = bounds(wrapped.outline);
  const shift = (ring: Polygon) => ring.map((p) => ({ x: p.x - b.cx, y: p.y - b.cy }));
  const outline = orient(shift(wrapped.outline), true);
  const letters = placed.letters.map((letter) => ({ outer: shift(letter.outer), holes: letter.holes.map(shift) }));
  const hole = wrapped.hole ? { x: wrapped.hole.x - b.cx, y: wrapped.hole.y - b.cy, r } : null;
  const inner = (borderWidth > 0 && insetPolygon(outline, borderWidth)) || outline;

  return {
    outline,
    inner,
    hasBorder: inner !== outline,
    hole,
    face: { outer: outline, holes: hole ? [holeRing(hole)] : [] },
    area: null,
    letters,
    warnings: [],
  };
}

let lastFrame: { key: string; font: Typeface | null; frame: Frame } | null = null;

/**
 * The frame for a spec. `font` and `text` only matter for shapes that wrap
 * the text; the most recent result is remembered, since the same frame is
 * asked for many times while a design is being edited.
 */
export function frameOf(spec: LabelSpec, font: Typeface | null = null, text: string = spec.text.content): Frame {
  const wraps = getShape(spec.shape.id).wrap !== undefined;
  const key = wraps
    ? JSON.stringify([spec.shape, spec.hole, spec.border, spec.text.size, spec.text.align, text])
    : JSON.stringify([spec.shape, spec.hole, spec.border, spec.text.padding]);
  const fontKey = wraps ? font : null;
  if (lastFrame?.key === key && lastFrame.font === fontKey) return lastFrame.frame;
  const frame = wraps ? wrappedFrame(spec, font, text) : fixedFrame(spec);
  lastFrame = { key, font: fontKey, frame };
  return frame;
}

/** Lays the text out on the frame. Null when there is nothing to place. */
export function placeText(spec: LabelSpec, frame: Frame, font: Typeface, text: string, maxScale?: number): PlacedText | null {
  if (frame.letters) return { scale: 1, letters: frame.letters };
  return frame.area ? setText(spec, font, text, frame.area, maxScale) : null;
}

/**
 * Builds the printable model for a label. Without a font (still loading) or
 * without text, the result is just the plate.
 */
export function buildLabel(spec: LabelSpec, font: Typeface | null, options: BuildOptions = {}): LabelModel {
  const text = options.text ?? spec.text.content;
  const frame = frameOf(spec, font, text);
  const warnings = [...frame.warnings];
  const t = spec.thickness;

  let placed: PlacedText | null = null;
  if (font && text.trim()) {
    placed = placeText(spec, frame, font, text, options.maxTextScale);
    if (!placed && warnings.length === 0) warnings.push('There is no room for text on this shape with the current settings.');
  }

  const build = (letters: Region[]) => {
    const plate = new Mesh();
    const textMesh = new Mesh();
    let overlay: Float32Array | null = null;
    let top = t;

    if (letters.length === 0 || spec.text.mode === 'raised') {
      plate.prism(frame.face, 0, t);
      const sink = Math.min(SINK, t / 2);
      for (const letter of letters) textMesh.prism(letter, t - sink, t + spec.text.height);
      if (letters.length) top = t + spec.text.height;
    } else {
      const depth = t > MIN_FLOOR + 0.1 ? Math.min(spec.text.height, t - MIN_FLOOR) : t / 2;
      const floorZ = t - depth;
      plate.pocketedPlate(frame.face, letters, floorZ, t);
      if (spec.text.mode === 'inlay') {
        for (const letter of letters) textMesh.prism(letter, floorZ, t);
      } else {
        const floors = new Mesh();
        for (const letter of letters) floors.cap(letter, floorZ + 0.02, true);
        overlay = floors.toArray();
      }
    }

    if (frame.hasBorder) {
      const ring: Region = { outer: frame.outline, holes: [orient(frame.inner, false)] };
      const target = spec.border.matchTextColour ? textMesh : plate;
      target.prism(ring, t - Math.min(SINK, t / 2), t + spec.border.height);
      top = Math.max(top, t + spec.border.height);
    }
    return { plate, textMesh, overlay, top };
  };

  let result: ReturnType<typeof build>;
  try {
    result = build(placed?.letters ?? []);
  } catch {
    // A font glyph the triangulator cannot handle should not take the app down.
    warnings.push('This text could not be turned into a solid; showing the plate only.');
    placed = null;
    result = build([]);
  }

  const flip = (tris: Float32Array) => (spec.mirror ? mirrorX(tris) : tris);
  const bodies: Body[] = [{ name: 'plate', triangles: flip(result.plate.toArray()) }];
  if (result.textMesh.triangleCount > 0) bodies.push({ name: 'text', triangles: flip(result.textMesh.toArray()) });

  const b = bounds(frame.outline);
  return {
    bodies,
    separateText: spec.text.mode === 'inlay' && bodies.length > 1,
    overlay: result.overlay ? flip(result.overlay) : null,
    size: { x: b.w, y: b.h, z: result.top },
    textSize: placed ? spec.text.size * placed.scale : null,
    textShrunk: placed ? placed.scale < 0.999 : false,
    warnings,
  };
}

/**
 * For a batch: the scale at which every entry fits, and the entry that needs
 * it. Exporting all entries at this scale gives a set with matching text size.
 */
export function batchScale(spec: LabelSpec, font: Typeface, entries: string[]): { scale: number; tightest: string | null } {
  // Shapes drawn around the text never shrink it: each entry gets its own outline.
  if (getShape(spec.shape.id).wrap) return { scale: 1, tightest: entries[0] ?? null };
  const frame = frameOf(spec);
  let scale = 1;
  let tightest: string | null = null;
  for (const entry of entries) {
    const placed = placeText(spec, frame, font, entry);
    if (placed && (tightest === null || placed.scale < scale)) {
      scale = placed.scale;
      tightest = entry;
    }
  }
  return { scale, tightest };
}
