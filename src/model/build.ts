import { missingGlyphs, textContours, type Typeface } from '../fonts/typeface';
import { insetPolygon, subtractRegions, unionRegions } from '../geometry/boolean';
import { addLoop, findHoleCenter, largestInscribedRect, type TextArea } from '../geometry/fit';
import { layoutLines, type LineBox } from '../geometry/layout';
import { bounds, circlePolygon, orient, type Circle, type Polygon, type Pt, type Region } from '../geometry/polygon';
import { qrMatrix, qrRegions } from '../geometry/qr';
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
  /** What could not be done as asked, in English. `issues` says the same as codes. */
  warnings: string[];
  /** The warnings as codes, in the same order, for an interface that words them itself. */
  issues: Issue[];
  /** Characters of the text that the font has no drawing for, each once. They were drawn as "?". */
  missingGlyphs: string[];
}

/** Something that could not be done as asked, so the tag was built without it. */
export type IssueCode =
  | 'loop-unattached'
  | 'border-too-wide'
  | 'hole-no-room'
  | 'text-needed'
  | 'text-not-outlined'
  | 'text-no-room'
  | 'lines-too-thin'
  | 'text-not-solid'
  | 'plate-too-thin'
  | 'qr-too-small';

export interface Issue {
  code: IssueCode;
}

/** The English for each issue. This is what `warnings` holds. */
export const ISSUE_TEXT: Record<IssueCode, string> = {
  'loop-unattached': 'A loop could not be attached to this shape, so it was left off.',
  'border-too-wide': 'The border is too wide for this shape, so it was left off.',
  'hole-no-room': 'There is no room for a hole of this size, so it was left off.',
  'text-needed': 'Type some text to give this tag its shape.',
  'text-not-outlined': 'This text could not be outlined.',
  'text-no-room': 'There is no room for text on this shape with the current settings.',
  'lines-too-thin': 'Some lines in this design are under 0.8 mm at this size and may not print. Try a larger width.',
  'text-not-solid': 'This text could not be turned into a solid; showing the plate only.',
  'plate-too-thin': 'The plate is too thin for a back inlay, so it was left off.',
  'qr-too-small': 'This tag is too small for the QR code on the back, so only the text was added.',
};

/** Collects issues as codes and as English together, so the two lists cannot drift apart. */
function issueList(from: readonly Issue[] = []) {
  const issues: Issue[] = [];
  const warnings: string[] = [];
  const add = (code: IssueCode) => {
    issues.push({ code });
    warnings.push(ISSUE_TEXT[code]);
  };
  for (const issue of from) add(issue.code);
  return { issues, warnings, add };
}

export interface BuildOptions {
  /** Use this text instead of the spec's (batch export). */
  text?: string;
  /** Cap on the text scale (batch export keeps all labels the same size). */
  maxTextScale?: number;
  /** Poppins typeface for the optional back watermark; falls back to `font` when that is already Poppins. */
  backFont?: Typeface | null;
}

const HOLE_EDGE_GAP = 2; // material between a hole and the edge, mm
const HOLE_TEXT_GAP = 1; // clear space between a hole and text, mm
const PAD_Y = 1; // minimum space above and below text, mm
const MIN_FLOOR = 0.4; // plate left under engraved or inlaid text, mm
const LINE_GAP = 0.25; // gap between lines, as a fraction of the text size
const MIN_LINE = 0.8; // artwork lines thinner than this may not print, mm (two passes of a 0.4 mm nozzle)
const TYPICAL_TEXT_ASPECT = 3; // a short word or two is about three times wider than tall
const BACK_WATERMARK_TEXT = '3dtag.app';
const BACK_WATERMARK_MAX_SIZE = 6; // max cap height in mm
const BACK_WATERMARK_DEPTH = 0.4; // inlay depth on the underside, mm
const BACK_WATERMARK_PAD_X = 2;
const BACK_WATERMARK_PAD_Y = 1;
const BACK_WATERMARK_MIN_HEIGHT = 2.5; // the text may be squeezed this far to make room for the QR code, mm
const BACK_WATERMARK_SHARE = 0.25; // of the height, for the text under the QR code
const BACK_QR_TEXT = 'HTTPS://3DTAG.APP'; // upper case packs into the smallest QR code
const BACK_QR_MIN_MODULE = 0.8; // smallest printable QR square, mm (two passes of a 0.4 mm nozzle)
const BACK_QR_MAX_SIZE = 30; // mm
const BACK_QR_QUIET = 2; // clear modules kept around the QR code
const BACK_QR_ASPECT = 0.8; // the QR code with its line of text is a little taller than wide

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
  /**
   * How far the shape's own outline was moved to re-centre the tag after a
   * hanging loop was added. Anything else the shape draws moves with it.
   */
  shift: Pt;
  /** Lettering already laid out, for shapes that wrap the text. */
  letters: Region[] | null;
  warnings: string[];
  issues: Issue[];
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
  const noted = issueList();
  const plain = outlineOf(spec.shape.id, params);
  const wantsBorder = spec.border.enabled && def.border !== false;
  const wantsHole = spec.hole.enabled && def.holeAnchors.length > 0;
  const anchor = wantsHole ? (def.holeAnchors.includes(spec.hole.anchor) ? spec.hole.anchor : def.holeAnchors[0]) : null;
  const r = spec.hole.diameter / 2;

  // A loop is a ring fused to the outside, so it changes the outline itself.
  let outline = plain;
  let hole: Circle | null = null;
  const looped = anchor !== null && spec.hole.style === 'loop';
  if (looped) {
    const loop = addLoop(plain, anchor, r, HOLE_EDGE_GAP + (wantsBorder ? spec.border.width : 0));
    if (loop) {
      outline = orient(loop.outline, true);
      hole = { ...loop.hole, r };
    } else {
      noted.add('loop-unattached');
    }
  }

  let inner = outline;
  // The face of the shape itself, without the loop: this is where text goes.
  let plainInner = plain;
  let hasBorder = false;
  if (wantsBorder) {
    const tidy = insetPolygon(outline, spec.border.width);
    if (tidy) {
      inner = tidy;
      plainInner = insetPolygon(plain, spec.border.width) ?? plain;
      hasBorder = true;
    } else {
      noted.add('border-too-wide');
    }
  }

  if (anchor !== null && !looped) {
    const centre = findHoleCenter(inner, anchor, r, HOLE_EDGE_GAP);
    if (centre) hole = { ...centre, r };
    else noted.add('hole-no-room');
  }

  // A hole inside the plate takes room from the text; a loop does not.
  const inside = hole && !looped ? hole : null;
  const keepOut = inside ? { ...inside, r: inside.r + HOLE_TEXT_GAP } : null;
  let area =
    def.textArea?.({ params, inner: plainInner, innerBounds: bounds(plainInner), hole: keepOut, holeAnchor: inside ? anchor : null }) ??
    largestInscribedRect(plainInner, keepOut ? [keepOut] : [], { aspect: TYPICAL_TEXT_ASPECT, padX: spec.text.padding, padY: PAD_Y });

  // Centre the finished tag, loop included, on the origin.
  let shift: Pt = { x: 0, y: 0 };
  if (outline !== plain) {
    const b = bounds(outline);
    shift = { x: -b.cx, y: -b.cy };
    const move = (ring: Polygon) => ring.map((p) => ({ x: p.x + shift.x, y: p.y + shift.y }));
    outline = move(outline);
    inner = hasBorder ? move(inner) : outline;
    if (hole) hole = { ...hole, x: hole.x + shift.x, y: hole.y + shift.y };
    if (area) area = { ...area, cx: area.cx + shift.x, cy: area.cy + shift.y };
  }

  return { outline, inner, hasBorder, hole, face: { outer: outline, holes: hole ? [holeRing(hole)] : [] }, area, shift, letters: null, warnings: noted.warnings, issues: noted.issues };
}

/** A frame drawn around the text, for shapes with a `wrap` function. */
function wrappedFrame(spec: LabelSpec, font: Typeface | null, text: string): Frame {
  const def = getShape(spec.shape.id);
  const standIn = (issue?: IssueCode): Frame => {
    const outline = outlineOf(spec.shape.id, spec.shape.params);
    const { warnings, issues } = issueList(issue ? [{ code: issue }] : []);
    return { outline, inner: outline, hasBorder: false, hole: null, face: { outer: outline, holes: [] }, area: null, shift: { x: 0, y: 0 }, letters: null, warnings, issues };
  };
  if (!font) return standIn();
  const placed = setText(spec, font, text, null);
  if (!placed) return standIn('text-needed');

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
  if (!wrapped) return standIn('text-not-outlined');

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
    shift: { x: 0, y: 0 },
    letters,
    warnings: [],
    issues: [],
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

interface BackStack {
  /** Size of one QR module, mm. */
  module: number;
  qr: { cx: number; cy: number; size: number };
  text: TextArea;
}

/**
 * Splits an area into a QR code with a line of text under it. `textBox` is
 * the text at its largest; `n` is the QR code's module count. Null when the
 * QR code would have to be too fine to print.
 */
function stackBack(area: TextArea, textBox: LineBox, n: number): BackStack | null {
  // Inside a round area, keep to the rectangle that fits within the ellipse.
  const fit = area.round ? Math.SQRT1_2 : 1;
  const availW = (area.w - BACK_WATERMARK_PAD_X * 2) * fit;
  const availH = (area.h - BACK_WATERMARK_PAD_Y * 2) * fit;
  // The QR code's share of the height includes the clear margin above and below it.
  const withQuiet = (n + BACK_QR_QUIET * 2) / n;
  const minSpan = BACK_QR_MIN_MODULE * n * withQuiet;
  if (availW < minSpan) return null;

  const natural = textBox.h * Math.min(1, availW / textBox.w);
  let textH = Math.min(natural, availH * BACK_WATERMARK_SHARE);
  if (availH - textH < minSpan) textH = availH - minSpan;
  if (textH < Math.min(BACK_WATERMARK_MIN_HEIGHT, natural)) return null;

  const span = Math.min(availW, availH - textH, BACK_QR_MAX_SIZE * withQuiet);
  const size = span / withQuiet;
  const module = size / n;
  const top = area.cy + (span + textH) / 2;
  return {
    module,
    qr: { cx: area.cx, cy: top - BACK_QR_QUIET * module - size / 2, size },
    text: { cx: area.cx, cy: top - span - textH / 2, w: availW, h: textH },
  };
}

/**
 * Lays out the back of the plate: a QR code for the site with "3dtag.app"
 * under it, or the text alone (with a warning) when the QR code does not fit.
 * Everything is mirrored in X so it reads correctly when the tag is flipped over.
 */
function placeBackWatermark(spec: LabelSpec, frame: Frame, font: Typeface): { regions: Region[]; warning: IssueCode | null } {
  const contours = textContours(font, BACK_WATERMARK_TEXT, BACK_WATERMARK_MAX_SIZE);
  if (contours.length === 0) return { regions: [], warning: null };
  const b = bounds(contours.flat());
  const textBox: LineBox = { minX: b.minX, minY: b.minY, w: b.w, h: b.h };

  const holeKeepOut =
    frame.hole && spec.hole.style !== 'loop' ? [{ ...frame.hole, r: frame.hole.r + HOLE_TEXT_GAP }] : [];
  const freeRect = (aspect: number) =>
    largestInscribedRect(frame.outline, holeKeepOut, { aspect, padX: BACK_WATERMARK_PAD_X, padY: BACK_WATERMARK_PAD_Y });

  // The QR code goes wherever it can be largest: the text area, or the best squarish spot on the plate.
  const modules = qrMatrix(BACK_QR_TEXT);
  let stack: BackStack | null = null;
  if (modules) {
    for (const area of [frame.area, freeRect(BACK_QR_ASPECT)]) {
      const candidate = area && stackBack(area, textBox, modules.length);
      if (candidate && candidate.module > (stack?.module ?? 0)) stack = candidate;
    }
  }

  const area = stack ? stack.text : (frame.area ?? freeRect(5));
  if (!area) return { regions: [], warning: null };
  const layout = layoutLines({
    lines: [textBox],
    gap: 0,
    area,
    padX: stack ? 0 : BACK_WATERMARK_PAD_X,
    padY: stack ? 0 : BACK_WATERMARK_PAD_Y,
    align: 'center',
    offsetY: 0,
  });
  if (!layout) return { regions: [], warning: null };

  const { dx, dy } = layout.offsets[0];
  const moved = contours.map((ring) => ring.map((p) => ({ x: p.x * layout.scale + dx, y: p.y * layout.scale + dy })));
  const flat = [...unionRegions(moved), ...(stack && modules ? qrRegions(modules, stack.qr) : [])];
  // Mirrored about the middle of its own spot, so it stays clear of an off-centre hole.
  const flipRing = (ring: Polygon) => ring.map((p) => ({ x: 2 * area.cx - p.x, y: p.y }));
  const regions = flat.map((region) => ({
    outer: orient(flipRing(region.outer), true),
    holes: region.holes.map((hole) => orient(flipRing(hole), false)),
  }));
  return { regions, warning: stack ? null : 'qr-too-small' };
}

/**
 * Builds the printable model for a label. Without a font (still loading) or
 * without text, the result is just the plate.
 */
export function buildLabel(spec: LabelSpec, font: Typeface | null, options: BuildOptions = {}): LabelModel {
  const text = options.text ?? spec.text.content;
  const frame = frameOf(spec, font, text);
  const noted = issueList(frame.issues);
  const t = spec.thickness;

  let placed: PlacedText | null = null;
  if (font && text.trim()) {
    placed = placeText(spec, frame, font, text, options.maxTextScale);
    if (!placed && noted.issues.length === 0) noted.add('text-no-room');
  }

  const watermarkFont = spec.backWatermark ? (options.backFont ?? (spec.text.font === 'poppins' ? font : null)) : null;
  const backMark = watermarkFont ? placeBackWatermark(spec, frame, watermarkFont) : null;
  let backLetters = backMark?.regions ?? [];

  const build = (letters: Region[], back: Region[]) => {
    const plate = new Mesh();
    const textMesh = new Mesh();
    let overlay: Float32Array | null = null;
    let top = t;

    const frontPocketed = letters.length > 0 && spec.text.mode !== 'raised';
    const frontFloorZ = frontPocketed ? t - (t > MIN_FLOOR + 0.1 ? Math.min(spec.text.height, t - MIN_FLOOR) : t / 2) : t;
    const maxBackDepth = frontFloorZ - MIN_FLOOR;
    const backDepth = back.length > 0 && maxBackDepth >= 0.2 ? Math.min(BACK_WATERMARK_DEPTH, maxBackDepth) : 0;

    if (frontPocketed || backDepth > 0) {
      plate.pocketedPlate(
        frame.face,
        frontPocketed ? letters : [],
        frontFloorZ,
        t,
        backDepth > 0 ? back : [],
        backDepth,
      );
      if (frontPocketed) {
        if (spec.text.mode === 'inlay') {
          for (const letter of letters) textMesh.prism(letter, frontFloorZ, t);
        } else {
          const floors = new Mesh();
          for (const letter of letters) floors.cap(letter, frontFloorZ + 0.02, true);
          overlay = floors.toArray();
        }
      }
      if (backDepth > 0) {
        for (const letter of back) textMesh.prism(letter, 0, backDepth);
      }
    } else {
      plate.prism(frame.face, 0, t);
    }

    // Raised parts stand exactly on the plate's top face. They must not reach
    // into it: in a 3MF the plate and text are separate parts, and slicers give
    // any overlap to the text, so the top base layer(s) would print the pattern.
    if (letters.length > 0 && spec.text.mode === 'raised') {
      for (const letter of letters) textMesh.prism(letter, t, t + spec.text.height);
      top = t + spec.text.height;
    }

    if (frame.hasBorder) {
      const ring: Region = { outer: frame.outline, holes: [orient(frame.inner, false)] };
      const target = spec.border.matchTextColour ? textMesh : plate;
      target.prism(ring, t, t + spec.border.height);
      top = Math.max(top, t + spec.border.height);
    }
    return { plate, textMesh, overlay, top, hasBackInlay: backDepth > 0 };
  };

  // A shape's own artwork is made as part of the lettering, so it shares the
  // text's height, mode and colour, and joins up with letters that touch it.
  const def = getShape(spec.shape.id);
  let raised = placed?.letters ?? [];
  if (def.artwork) {
    const art = def.artwork(spec.shape.params);
    const { x, y } = frame.shift;
    const ringsOf = (regions: Region[]) => regions.flatMap((region) => [region.outer, ...region.holes]);
    // The artwork moves with the outline when a loop re-centred the tag; the letters are already in place.
    const artRings = ringsOf(art.regions).map((ring) => (x || y ? ring.map((p) => ({ x: p.x + x, y: p.y + y })) : ring));
    const rings = [...artRings, ...ringsOf(raised)];
    // Keep the pattern clear of a hole through the plate, as text is. A loop's hole is already outside it.
    const h = spec.hole.style === 'loop' ? null : frame.hole;
    raised = h ? subtractRegions(rings, [circlePolygon(h.x, h.y, h.r + HOLE_TEXT_GAP, 40)]) : unionRegions(rings);
    if (art.thinnest < MIN_LINE) noted.add('lines-too-thin');
  }

  let result: ReturnType<typeof build>;
  try {
    result = build(raised, backLetters);
  } catch {
    // A font glyph the triangulator cannot handle should not take the app down.
    noted.add('text-not-solid');
    placed = null;
    backLetters = [];
    result = build([], []);
  }

  if (backLetters.length > 0 && !result.hasBackInlay) {
    noted.add('plate-too-thin');
  } else if (result.hasBackInlay && backMark?.warning) {
    noted.add(backMark.warning);
  }

  const flip = (tris: Float32Array) => (spec.mirror ? mirrorX(tris) : tris);
  const bodies: Body[] = [{ name: 'plate', triangles: flip(result.plate.toArray()) }];
  if (result.textMesh.triangleCount > 0) bodies.push({ name: 'text', triangles: flip(result.textMesh.toArray()) });

  const b = bounds(frame.outline);
  return {
    bodies,
    separateText: (spec.text.mode === 'inlay' || result.hasBackInlay) && bodies.length > 1,
    overlay: result.overlay ? flip(result.overlay) : null,
    size: { x: b.w, y: b.h, z: result.top },
    textSize: placed ? spec.text.size * placed.scale : null,
    textShrunk: placed ? placed.scale < 0.999 : false,
    warnings: noted.warnings,
    issues: noted.issues,
    // The separators between lines are not drawn, so they are not looked for.
    missingGlyphs: font ? missingGlyphs(font, parseLines(text).map((line) => line.text).join('')) : [],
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
