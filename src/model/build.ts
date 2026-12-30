import { missingGlyphs, textContours, type Typeface } from '../fonts/typeface';
import { insetPolygon, subtractRegions, unionRegions } from '../geometry/boolean';
import { addLoop, findHoleCenter, largestInscribedRect, type TextArea } from '../geometry/fit';
import { layoutLines, type LineBox } from '../geometry/layout';
import { bounds, circlePolygon, orient, type Circle, type Polygon, type Pt, type Region } from '../geometry/polygon';
import { compactLink, qrMatrix, qrRegions } from '../geometry/qr';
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
  /** What became of the text and the QR code on the back. */
  back: {
    /** Text size actually used, in mm, or null when there is no text on the back. */
    textSize: number | null;
    textShrunk: boolean;
    /** Side of the QR code as made, in mm, or null when there is none. */
    qrSize: number | null;
    missingGlyphs: string[];
  };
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
  | 'back-text-no-room'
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
  'lines-too-thin': 'Some lines in this design are under 0.4 mm at this size. You might need a smaller nozzle to print them successfully.',
  'text-not-solid': 'This text could not be turned into a solid; showing the plate only.',
  'plate-too-thin': 'The plate is too thin for anything on the back, so the back was left plain.',
  'back-text-no-room': 'There is no room for the text on the back, so it was left off.',
  'qr-too-small': 'There is no room for this QR code on the back, so it was left off. Try a larger tag or a shorter link.',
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
  /** Typeface of the text on the back; falls back to `font` when both sides use the same one. */
  backFont?: Typeface | null;
}

const HOLE_EDGE_GAP = 2; // material between a hole and the edge, mm
const HOLE_TEXT_GAP = 1; // clear space between a hole and text, mm
const PAD_Y = 1; // minimum space above and below text, mm
const MIN_FLOOR = 0.4; // plate left under engraved or inlaid text, mm
const LINE_GAP = 0.25; // gap between lines, as a fraction of the text size
const MIN_LINE = 0.4; // artwork lines thinner than this may not print, mm (one pass of the usual 0.4 mm nozzle)
const TYPICAL_TEXT_ASPECT = 3; // a short word or two is about three times wider than tall
const MIN_BACK_DEPTH = 0.2; // a shallower pocket in the back is less than a layer, mm
const BACK_PAD_X = 2; // clear space on either side of the QR code, mm
const BACK_TEXT_MIN_LINE = 2.5; // each line of text may be squeezed this far to make room for the QR code, mm
const BACK_TEXT_SHARE = 0.25; // of the height, for the text under the QR code when there is not room for both in full
const BACK_TEXT_ASPECT = 5; // a line of text alone on the back is much wider than tall
const QR_MIN_MODULE = 0.8; // smallest printable QR square, mm (two passes of a 0.4 mm nozzle)
const QR_QUIET = 2; // clear modules kept around the QR code
const QR_TEXT_ASPECT = 0.8; // the QR code with a line of text is a little taller than wide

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

/** What it takes to set a piece of text, on either side of the plate. */
type TextSettings = Pick<LabelSpec['text'], 'size' | 'align' | 'padding' | 'offsetY'>;

/** Text drawn at the requested size, one entry per line, not yet put anywhere. */
interface TextBlock {
  lines: Polygon[][];
  boxes: LineBox[];
  gap: number;
  w: number;
  h: number;
}

function drawText(size: number, font: Typeface, text: string): TextBlock | null {
  const lines = parseLines(text)
    .map((line) => textContours(font, line.text, size * line.scale))
    .filter((contours) => contours.length > 0);
  if (lines.length === 0) return null;

  const boxes: LineBox[] = lines.map((contours) => {
    const b = bounds(contours.flat());
    return { minX: b.minX, minY: b.minY, w: b.w, h: b.h };
  });
  const gap = size * LINE_GAP;
  return {
    lines,
    boxes,
    gap,
    w: Math.max(...boxes.map((box) => box.w)),
    h: boxes.reduce((sum, box) => sum + box.h, 0) + gap * (boxes.length - 1),
  };
}

/**
 * Sets text into an area, shrinking it to fit. With no area the text is set
 * at full size around the origin, for shapes that are drawn around it.
 */
function setText(settings: TextSettings, block: TextBlock, area: TextArea | null, padY = PAD_Y, maxScale?: number): PlacedText | null {
  const free = area === null;
  const layout = layoutLines({
    lines: block.boxes,
    gap: block.gap,
    area: area ?? { cx: 0, cy: 0, w: block.w, h: block.h },
    padX: free ? 0 : settings.padding,
    padY: free ? 0 : padY,
    align: settings.align,
    offsetY: free ? 0 : settings.offsetY,
    maxScale: free ? undefined : maxScale,
  });
  if (!layout) return null;

  const moved = block.lines.flatMap((contours, i) => {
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
  const block = drawText(spec.text.size, font, text);
  const placed = block && setText(spec.text, block, null);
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
  const block = frame.area && drawText(spec.text.size, font, text);
  return block ? setText(spec.text, block, frame.area, PAD_Y, maxScale) : null;
}

interface BackStack {
  /** Size of one QR module, mm. */
  module: number;
  qr: { cx: number; cy: number; size: number };
  /** Where the text goes, or null when the QR code is alone. */
  text: TextArea | null;
}

/**
 * Fits a QR code of `n` modules into an area, with `block` under it when there
 * is text. When there is not room for both in full, the text gives way first,
 * down to its share of the height. Null when the QR code would have to be too
 * fine to print.
 */
function stackBack(area: TextArea, block: TextBlock | null, n: number, back: LabelSpec['back']): BackStack | null {
  // Inside a round area, keep to the rectangle that fits within the ellipse.
  const fit = area.round ? Math.SQRT1_2 : 1;
  const availW = (area.w - BACK_PAD_X * 2) * fit;
  const availH = (area.h - PAD_Y * 2) * fit;
  // The QR code's share of the height includes the clear margin above and below it.
  const withQuiet = (n + QR_QUIET * 2) / n;
  const minSpan = QR_MIN_MODULE * n * withQuiet;
  const wanted = Math.min(availW, Math.max(minSpan, back.qr.size * withQuiet));
  if (availW < minSpan || availH < minSpan) return null;

  let textH = 0;
  if (block) {
    const textW = area.w * fit - back.text.padding * 2;
    if (textW <= 0) return null;
    const natural = block.h * Math.min(1, textW / block.w);
    textH = Math.min(natural, Math.max(availH - wanted, availH * BACK_TEXT_SHARE));
    if (availH - textH < minSpan) textH = availH - minSpan;
    if (textH < Math.min(BACK_TEXT_MIN_LINE * block.lines.length, natural)) return null;
  }

  const span = Math.min(wanted, availH - textH);
  const size = span / withQuiet;
  const module = size / n;
  const room = (availH - span - textH) / 2;
  const top = area.cy + Math.min(room, Math.max(-room, back.offsetY)) + (span + textH) / 2;
  return {
    module,
    qr: { cx: area.cx, cy: top - QR_QUIET * module - size / 2, size },
    text: block && { cx: area.cx, cy: top - span - textH / 2, w: area.w * fit, h: textH },
  };
}

interface PlacedBack {
  regions: Region[];
  issues: IssueCode[];
  textScale: number | null;
  qrSize: number | null;
}

/**
 * Lays out the back of the plate: the QR code with the text under it, or
 * whichever of the two there is. When both are wanted and only one fits, the
 * text stays. Everything is mirrored in X so it reads correctly when the tag
 * is flipped over. `font` is only needed when there is text.
 */
function placeBack(spec: LabelSpec, frame: Frame, font: Typeface | null): PlacedBack {
  const { back } = spec;
  const block = back.text.enabled && font ? drawText(back.text.size, font, back.text.content) : null;
  const link = back.qr.enabled ? back.qr.content.trim() : '';
  const modules = link ? qrMatrix(compactLink(link)) : null;
  const issues: IssueCode[] = [];

  const holeKeepOut = frame.hole && spec.hole.style !== 'loop' ? [{ ...frame.hole, r: frame.hole.r + HOLE_TEXT_GAP }] : [];
  // The back as a whole may be roomier than the area the front text has.
  const areas = (aspect: number): TextArea[] =>
    [frame.area, largestInscribedRect(frame.outline, holeKeepOut, { aspect, padX: BACK_PAD_X, padY: PAD_Y })].filter((area) => area !== null);

  /** The QR code goes wherever it can be largest, and between equals where its text can be. */
  const stackWith = (text: TextBlock | null): BackStack | null => {
    let best: BackStack | null = null;
    if (!modules) return null;
    for (const area of areas(text ? QR_TEXT_ASPECT : 1)) {
      const candidate = stackBack(area, text, modules.length, back);
      if (!candidate) continue;
      const gain = candidate.module - (best?.module ?? 0);
      if (!best || gain > 1e-6 || (gain > -1e-6 && (candidate.text?.h ?? 0) > (best.text?.h ?? 0))) best = candidate;
    }
    return best;
  };

  let stack = stackWith(block);
  let words: PlacedText | null = null;
  let cx = stack?.qr.cx ?? 0;
  if (block && stack?.text) {
    words = setText({ ...back.text, offsetY: 0 }, block, stack.text, 0);
  } else if (block) {
    for (const area of areas(BACK_TEXT_ASPECT)) {
      const candidate = setText({ ...back.text, offsetY: back.offsetY }, block, area);
      if (!candidate || candidate.scale <= (words?.scale ?? 0)) continue;
      words = candidate;
      cx = area.cx;
    }
    if (!words) {
      stack = stackWith(null);
      cx = stack?.qr.cx ?? 0;
    }
  }
  if (block && !words) issues.push('back-text-no-room');
  if (link && !stack) issues.push('qr-too-small');

  const flat = [...(words?.letters ?? []), ...(stack && modules ? qrRegions(modules, stack.qr) : [])];
  // Mirrored about the middle of its own spot, so it stays clear of an off-centre hole.
  const flipRing = (ring: Polygon) => ring.map((p) => ({ x: 2 * cx - p.x, y: p.y }));
  const regions = flat.map((region) => ({
    outer: orient(flipRing(region.outer), true),
    holes: region.holes.map((hole) => orient(flipRing(hole), false)),
  }));
  return { regions, issues, textScale: words?.scale ?? null, qrSize: stack?.qr.size ?? null };
}

/**
 * What is left of a design that has no plate: there is nothing for a hole to go
 * through, for text to be cut into or for the back to be on. The settings stay
 * in the design and come back with the plate.
 */
export function withoutBase(spec: LabelSpec): LabelSpec {
  return {
    ...spec,
    text: { ...spec.text, mode: 'raised' },
    hole: { ...spec.hole, enabled: false },
    back: { ...spec.back, text: { ...spec.back.text, enabled: false }, qr: { ...spec.back.qr, enabled: false } },
  };
}

/**
 * Builds the printable model for a label. Without a font (still loading) or
 * without text, the result is just the plate.
 */
export function buildLabel(design: LabelSpec, font: Typeface | null, options: BuildOptions = {}): LabelModel {
  const spec = design.base ? design : withoutBase(design);
  const text = options.text ?? spec.text.content;
  const frame = frameOf(spec, font, text);
  const noted = issueList(frame.issues);
  // Without a plate everything stands on the bed itself.
  const t = spec.base ? spec.thickness : 0;

  let placed: PlacedText | null = null;
  if (font && text.trim()) {
    placed = placeText(spec, frame, font, text, options.maxTextScale);
    if (!placed && noted.issues.length === 0) noted.add('text-no-room');
  }

  const backWords = spec.back.text.enabled ? spec.back.text.content : '';
  const backFont = options.backFont ?? (spec.back.text.font === spec.text.font ? font : null);
  // Nothing goes on the back while its font is on the way, or the QR code would jump when the text joins it.
  const back = backWords.trim() && !backFont ? null : placeBack(spec, frame, backFont);
  let backLetters = back?.regions ?? [];

  const build = (letters: Region[], back: Region[]) => {
    const plate = new Mesh();
    const textMesh = new Mesh();
    const floors = new Mesh();
    let top = t;

    const frontPocketed = letters.length > 0 && spec.text.mode !== 'raised';
    const frontFloorZ = frontPocketed ? t - (t > MIN_FLOOR + 0.1 ? Math.min(spec.text.height, t - MIN_FLOOR) : t / 2) : t;
    const maxBackDepth = frontFloorZ - MIN_FLOOR;
    const backDepth = back.length > 0 && maxBackDepth >= MIN_BACK_DEPTH ? Math.min(spec.back.depth, maxBackDepth) : 0;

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
          for (const letter of letters) floors.cap(letter, frontFloorZ + 0.02, true);
        }
      }
      if (backDepth > 0) {
        for (const letter of back) {
          if (spec.back.mode === 'inlay') textMesh.prism(letter, 0, backDepth);
          else floors.cap(letter, backDepth - 0.02, false);
        }
      }
    } else if (spec.base) {
      plate.prism(frame.face, 0, t);
    } else if (letters.length === 0 && !frame.hasBorder) {
      // A plain shape with nothing on it is all there is to make.
      textMesh.prism(frame.face, 0, spec.text.height);
      top = spec.text.height;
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
    return { plate, textMesh, overlay: floors.triangleCount > 0 ? floors.toArray() : null, top, hasBack: backDepth > 0 };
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

  if (backLetters.length > 0 && !result.hasBack) noted.add('plate-too-thin');
  else back?.issues.forEach(noted.add);

  const flip = (tris: Float32Array) => (spec.mirror ? mirrorX(tris) : tris);
  const bodies: Body[] = [];
  if (result.plate.triangleCount > 0) bodies.push({ name: 'plate', triangles: flip(result.plate.toArray()) });
  if (result.textMesh.triangleCount > 0) bodies.push({ name: 'text', triangles: flip(result.textMesh.toArray()) });

  // The separators between lines are not drawn, so they are not looked for.
  const missing = (face: Typeface | null, words: string) => (face ? missingGlyphs(face, parseLines(words).map((line) => line.text).join('')) : []);

  const b = bounds(spec.base || frame.hasBorder || raised.length === 0 ? frame.outline : raised.flatMap((region) => region.outer));
  return {
    bodies,
    separateText: (spec.text.mode === 'inlay' || (result.hasBack && spec.back.mode === 'inlay')) && bodies.length > 1,
    overlay: result.overlay ? flip(result.overlay) : null,
    size: { x: b.w, y: b.h, z: result.top },
    textSize: placed ? spec.text.size * placed.scale : null,
    textShrunk: placed ? placed.scale < 0.999 : false,
    warnings: noted.warnings,
    issues: noted.issues,
    missingGlyphs: missing(font, text),
    back: {
      textSize: result.hasBack && back?.textScale ? spec.back.text.size * back.textScale : null,
      textShrunk: result.hasBack && back?.textScale ? back.textScale < 0.999 : false,
      qrSize: result.hasBack ? (back?.qrSize ?? null) : null,
      missingGlyphs: missing(backFont, backWords),
    },
  };
}

/**
 * For a batch: the scale at which every entry fits, and the entry that needs
 * it. Exporting all entries at this scale gives a set with matching text size.
 */
export function batchScale(design: LabelSpec, font: Typeface, entries: string[]): { scale: number; tightest: string | null } {
  const spec = design.base ? design : withoutBase(design);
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
