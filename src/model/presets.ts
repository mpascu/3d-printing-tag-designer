import { defaultParams, getShape, isCustomShapeId } from '../shapes/registry';
import { defaultSpec, sanitizeSpec, type LabelSpec } from './spec';

/**
 * A preset is a set of starting values for a kind of tag: how thick a keychain
 * is, that it hangs from a loop, and so on. It is part of a `LabelSpec`, holds
 * no words of its own, and everything it sets can be changed afterwards.
 */
export interface PresetDefaults {
  shape?: LabelSpec['shape'];
  base?: boolean;
  thickness?: number;
  text?: Partial<Omit<LabelSpec['text'], 'content'>>;
  hole?: Partial<LabelSpec['hole']>;
  border?: Partial<LabelSpec['border']>;
  mirror?: boolean;
}

export interface Preset {
  /** What it is stored under. The interface has translated names for the ones below. */
  slug: string;
  name: string;
  hint: string | null;
  defaults: PresetDefaults;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const FIELDS = {
  text: ['font', 'size', 'height', 'mode', 'align', 'padding', 'offsetY'],
  hole: ['enabled', 'diameter', 'anchor', 'style'],
  border: ['enabled', 'width', 'height', 'matchTextColour'],
} as const;

/** The plain tag with some of its settings replaced, tidied like any design from outside. */
function laidOver(defaults: Record<string, unknown>, knownFonts?: readonly string[]): LabelSpec {
  const plain = defaultSpec();
  const group = (key: keyof typeof FIELDS) => ({ ...plain[key], ...(isRecord(defaults[key]) ? defaults[key] : {}) });
  const shapeIn = isRecord(defaults.shape) && typeof defaults.shape.id === 'string' ? defaults.shape : null;
  const shape = shapeIn ? { id: shapeIn.id, params: { ...defaultParams(shapeIn.id as string), ...(isRecord(shapeIn.params) ? shapeIn.params : {}) } } : plain.shape;
  return sanitizeSpec({ ...plain, ...defaults, shape, text: { ...group('text'), content: '' }, hole: group('hole'), border: group('border') }, knownFonts);
}

/**
 * Reads a preset's values from untrusted input: keeps the settings a preset
 * may have, brings each within the editor's limits and drops the rest.
 */
export function sanitizePreset(input: unknown, knownFonts?: readonly string[]): PresetDefaults {
  if (!isRecord(input)) return {};
  const spec = laidOver(input, knownFonts);
  const out: PresetDefaults = {};
  if (isRecord(input.shape) && input.shape.id === spec.shape.id && !isCustomShapeId(spec.shape.id)) out.shape = spec.shape;
  if (typeof input.base === 'boolean') out.base = spec.base;
  if (input.thickness !== undefined) out.thickness = spec.thickness;
  if (typeof input.mirror === 'boolean') out.mirror = spec.mirror;
  for (const key of ['text', 'hole', 'border'] as const) {
    const given = input[key];
    if (!isRecord(given)) continue;
    const kept = Object.fromEntries(FIELDS[key].filter((field) => given[field] !== undefined).map((field) => [field, (spec[key] as Record<string, unknown>)[field]]));
    // Where a hole can go depends on the shape, which may come later: any edge is kept as given.
    if (key === 'hole' && ['top', 'bottom', 'left', 'right'].includes(given.anchor as string)) kept.anchor = given.anchor;
    if (Object.keys(kept).length > 0) Object.assign(out, { [key]: kept });
  }
  return out;
}

/**
 * A new tag with a preset's values. With `shape`, the tag is made from that
 * shape, such as a drawing, and the preset's own is left out.
 */
export function specFromPreset(defaults: PresetDefaults, options: { shape?: LabelSpec['shape']; text?: string } = {}): LabelSpec {
  const spec = laidOver({ ...defaults, ...(options.shape ? { shape: options.shape } : {}) });
  return { ...spec, text: { ...spec.text, content: options.text ?? '' } };
}

/** The shape a preset starts from, by name, for a picture of it. */
export const presetShape = (defaults: PresetDefaults): string => getShape(defaults.shape?.id ?? defaultSpec().shape.id).id;

/**
 * The presets the app comes with. A connected build replaces them with the
 * ones its server offers; these are for a build without one, and for when it
 * cannot be reached.
 */
export const BUILT_IN_PRESETS: Preset[] = [
  {
    slug: 'keychain',
    name: 'Keychain',
    hint: 'Thin and light, with a loop for the ring.',
    defaults: { shape: { id: 'contour', params: { margin: 3, smoothing: 2 } }, thickness: 1.8, text: { height: 0.6, size: 14 }, hole: { enabled: true, style: 'loop', diameter: 4, anchor: 'left' } },
  },
  {
    slug: 't-shirt-stamp',
    name: 'T-shirt stamp',
    hint: 'Only the drawing and the text, with no base, to iron on.',
    defaults: { base: false, text: { height: 1, size: 14 }, hole: { enabled: false }, border: { enabled: false }, mirror: false },
  },
  {
    slug: 'text-label',
    name: 'Text label',
    hint: 'A plain plate with a border, for drawers and boxes.',
    defaults: { shape: { id: 'rectangle', params: { width: 80, height: 25, cornerRadius: 2 } }, thickness: 1.6, text: { height: 0.6, size: 12 }, hole: { enabled: false }, border: { enabled: true, width: 1, height: 0.6 } },
  },
  {
    slug: 'business-card',
    name: 'Business card',
    hint: 'The size of a paper one, and thin enough for a wallet.',
    defaults: { shape: { id: 'rectangle', params: { width: 85, height: 55, cornerRadius: 3 } }, thickness: 1.2, text: { height: 0.4, size: 10 }, hole: { enabled: false } },
  },
  {
    slug: 'tag',
    name: 'Tag',
    hint: 'The classic luggage tag, with a hole at the pointed end.',
    defaults: { shape: { id: 'tag', params: { size: 70 } }, thickness: 1.8, text: { height: 0.6, size: 13 }, hole: { enabled: true, style: 'inside', diameter: 4.5, anchor: 'left' } },
  },
  {
    slug: 'pet-tag',
    name: 'Pet tag',
    hint: 'A little thicker, to stand up to a collar.',
    defaults: { shape: { id: 'bone', params: { size: 50 } }, thickness: 2.4, text: { height: 0.6, size: 8 }, hole: { enabled: true, style: 'loop', diameter: 4, anchor: 'top' } },
  },
  {
    slug: 'plant-marker',
    name: 'Plant marker',
    hint: 'A stake with a point for the soil.',
    defaults: { shape: { id: 'stake', params: { length: 130, width: 18 } }, thickness: 2, text: { height: 0.6, size: 11 }, hole: { enabled: false } },
  },
  {
    slug: 'ornament',
    name: 'Ornament',
    hint: 'To hang on a tree or in a window.',
    defaults: { shape: { id: 'star', params: { size: 80, points: 5 } }, thickness: 2.4, text: { height: 0.8, size: 10 }, hole: { enabled: true, style: 'loop', diameter: 3, anchor: 'top' } },
  },
];
