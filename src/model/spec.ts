import type { HoleAnchor } from '../geometry/fit';
import { defaultParams, getShape, hasShape } from '../shapes/registry';
import type { ShapeDefinition } from '../shapes/types';

/**
 * LabelSpec is the complete description of one tag. It is plain JSON on
 * purpose: it is what gets saved, what the model builder consumes, and the
 * natural thing for an AI feature (or an import) to produce. Anything coming
 * from outside the app should pass through `sanitizeSpec` first.
 */
export type TextMode = 'raised' | 'inlay' | 'engraved';
export type TextAlign = 'left' | 'center' | 'right';
/** The back lies on the print bed, so nothing can stand out from it. */
export type BackMode = 'inlay' | 'engraved';
/** A hole through the plate itself, or through a ring fused to its edge. */
export type HoleStyle = 'inside' | 'loop';

export interface LabelSpec {
  version: 1;
  shape: { id: string; params: Record<string, number> };
  /**
   * Whether there is a plate at all. Without one only what stands on it is
   * made, from the print bed up: see `withoutBase` in build.ts.
   */
  base: boolean;
  /** Plate thickness in mm. */
  thickness: number;
  text: {
    /** Raw text; see parseLines for the "|" and "//" line syntax. */
    content: string;
    font: string;
    /** Requested cap size in mm. Text shrinks automatically when it will not fit. */
    size: number;
    /** Raised height, engraving depth or inlay depth in mm, depending on mode. */
    height: number;
    mode: TextMode;
    align: TextAlign;
    /** Minimum horizontal gap between text and the edge of the text area, mm. */
    padding: number;
    /** Vertical nudge in mm; positive moves text up. */
    offsetY: number;
  };
  hole: { enabled: boolean; diameter: number; anchor: HoleAnchor; style: HoleStyle };
  border: { enabled: boolean; width: number; height: number; matchTextColour: boolean };
  /** Mirror left-to-right, for stamps that print a readable impression. */
  mirror: boolean;
  /** The underside of the plate: a QR code with text under it, or either one alone. */
  back: {
    /** The same settings as the front text has. */
    text: { enabled: boolean; content: string; font: string; size: number; align: TextAlign; padding: number };
    /** `size` is the side of the code in mm. It gives way when it does not fit or could not be scanned. */
    qr: { enabled: boolean; content: string; size: number };
    /** How the text and the QR code are made, and how deep they go into the plate, in mm. */
    mode: BackMode;
    depth: number;
    /** Vertical nudge in mm for the two together; positive moves them up. */
    offsetY: number;
  };
}

export interface Limit {
  min: number;
  max: number;
  step: number;
  default: number;
}

export const LIMITS = {
  thickness: { min: 0.4, max: 10, step: 0.1, default: 3 },
  textSize: { min: 3, max: 40, step: 0.5, default: 10 },
  textHeight: { min: 0.3, max: 5, step: 0.1, default: 1.2 },
  padding: { min: 0, max: 20, step: 0.5, default: 4 },
  offsetY: { min: -10, max: 10, step: 0.5, default: 0 },
  holeDiameter: { min: 2, max: 8, step: 0.5, default: 3 },
  borderWidth: { min: 0.5, max: 5, step: 0.5, default: 1.5 },
  borderHeight: { min: 0.3, max: 5, step: 0.1, default: 1.2 },
  backTextSize: { min: 3, max: 40, step: 0.5, default: 6 },
  backPadding: { min: 0, max: 20, step: 0.5, default: 2 },
  backDepth: { min: 0.2, max: 3, step: 0.1, default: 0.4 },
  qrSize: { min: 15, max: 100, step: 1, default: 30 },
} satisfies Record<string, Limit>;

export const DEFAULT_SHAPE = 'rectangle';
export const DEFAULT_FONT = 'poppins';
export const MAX_TEXT_LENGTH = 200;
export const MAX_QR_LENGTH = 300;

export function defaultSpec(): LabelSpec {
  return {
    version: 1,
    shape: { id: DEFAULT_SHAPE, params: defaultParams(DEFAULT_SHAPE) },
    base: true,
    thickness: LIMITS.thickness.default,
    text: {
      content: 'Title | Subtitle',
      font: DEFAULT_FONT,
      size: LIMITS.textSize.default,
      height: LIMITS.textHeight.default,
      mode: 'raised',
      align: 'center',
      padding: LIMITS.padding.default,
      offsetY: LIMITS.offsetY.default,
    },
    hole: { enabled: false, diameter: LIMITS.holeDiameter.default, anchor: 'right', style: 'inside' },
    border: { enabled: false, width: LIMITS.borderWidth.default, height: LIMITS.borderHeight.default, matchTextColour: false },
    mirror: false,
    back: {
      text: {
        enabled: false,
        content: '3dtag.app',
        font: DEFAULT_FONT,
        size: LIMITS.backTextSize.default,
        align: 'center',
        padding: LIMITS.backPadding.default,
      },
      qr: { enabled: false, content: 'https://3dtag.app', size: LIMITS.qrSize.default },
      mode: 'inlay',
      depth: LIMITS.backDepth.default,
      offsetY: LIMITS.offsetY.default,
    },
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function clampTo(value: unknown, limit: Limit): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return limit.default;
  return Math.min(limit.max, Math.max(limit.min, n));
}

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

const ALIGNS = ['left', 'center', 'right'] as const;

/** `legacy` is the switch designs had before the back could be edited: it put the default text and QR code there. */
function sanitizeBack(input: unknown, legacy: boolean, isFont: (id: unknown) => id is string): LabelSpec['back'] {
  const base = defaultSpec().back;
  if (!isRecord(input)) return { ...base, text: { ...base.text, enabled: legacy }, qr: { ...base.qr, enabled: legacy } };
  const text = isRecord(input.text) ? input.text : {};
  const qr = isRecord(input.qr) ? input.qr : {};
  return {
    text: {
      enabled: text.enabled === true,
      content: typeof text.content === 'string' ? text.content.slice(0, MAX_TEXT_LENGTH) : base.text.content,
      font: isFont(text.font) ? text.font : DEFAULT_FONT,
      size: clampTo(text.size, LIMITS.backTextSize),
      align: oneOf(text.align, ALIGNS, 'center'),
      padding: clampTo(text.padding, LIMITS.backPadding),
    },
    qr: {
      enabled: qr.enabled === true,
      content: typeof qr.content === 'string' ? qr.content.slice(0, MAX_QR_LENGTH) : base.qr.content,
      size: clampTo(qr.size, LIMITS.qrSize),
    },
    mode: oneOf(input.mode, ['inlay', 'engraved'] as const, 'inlay'),
    depth: clampTo(input.depth, LIMITS.backDepth),
    offsetY: clampTo(input.offsetY, LIMITS.offsetY),
  };
}

/**
 * Turns untrusted input into a valid spec: unknown shapes and fonts fall back
 * to defaults, numbers are clamped to their limits, and anything missing is
 * filled in. `knownFonts` is passed in so this module stays UI-free.
 * `extraShape` is accepted as the spec's shape without being in the registry,
 * for a design that brings its own artwork.
 */
export function sanitizeSpec(input: unknown, knownFonts?: readonly string[], extraShape?: ShapeDefinition): LabelSpec {
  const base = defaultSpec();
  if (!isRecord(input)) return base;

  const shapeIn = isRecord(input.shape) ? input.shape : {};
  const brought = extraShape !== undefined && shapeIn.id === extraShape.id;
  const shapeId = typeof shapeIn.id === 'string' && (brought || hasShape(shapeIn.id)) ? shapeIn.id : DEFAULT_SHAPE;
  const def = (brought && extraShape) || getShape(shapeId);
  const paramsIn = isRecord(shapeIn.params) ? shapeIn.params : {};
  const params: Record<string, number> = {};
  for (const p of def.params) {
    const value = clampTo(paramsIn[p.key], p);
    params[p.key] = p.integer ? Math.round(value) : value;
  }

  const textIn = isRecord(input.text) ? input.text : {};
  const holeIn = isRecord(input.hole) ? input.hole : {};
  const borderIn = isRecord(input.border) ? input.border : {};
  const isFont = (id: unknown): id is string => typeof id === 'string' && (!knownFonts || knownFonts.includes(id));
  const font = isFont(textIn.font) ? textIn.font : DEFAULT_FONT;
  const anchors = def.holeAnchors;

  return {
    version: 1,
    shape: { id: shapeId, params },
    base: input.base !== false,
    thickness: clampTo(input.thickness, LIMITS.thickness),
    text: {
      content: typeof textIn.content === 'string' ? textIn.content.slice(0, MAX_TEXT_LENGTH) : base.text.content,
      font,
      size: clampTo(textIn.size, LIMITS.textSize),
      height: clampTo(textIn.height, LIMITS.textHeight),
      mode: oneOf(textIn.mode, ['raised', 'inlay', 'engraved'] as const, 'raised'),
      align: oneOf(textIn.align, ALIGNS, 'center'),
      padding: clampTo(textIn.padding, LIMITS.padding),
      offsetY: clampTo(textIn.offsetY, LIMITS.offsetY),
    },
    hole: {
      // Kept even when the current shape cannot take a hole, so the choice
      // survives a detour through such a shape. The model builder ignores it.
      enabled: holeIn.enabled === true,
      diameter: clampTo(holeIn.diameter, LIMITS.holeDiameter),
      anchor: oneOf(holeIn.anchor, anchors, anchors[0] ?? 'top'),
      style: oneOf(holeIn.style, ['inside', 'loop'] as const, 'inside'),
    },
    border: {
      enabled: borderIn.enabled === true,
      width: clampTo(borderIn.width, LIMITS.borderWidth),
      height: clampTo(borderIn.height, LIMITS.borderHeight),
      matchTextColour: borderIn.matchTextColour === true,
    },
    mirror: input.mirror === true,
    back: sanitizeBack(input.back, input.backWatermark === true, isFont),
  };
}
