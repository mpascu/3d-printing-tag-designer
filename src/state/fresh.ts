import type { DesignColours } from '../model/document';
import { defaultSpec, sanitizeSpec, type LabelSpec } from '../model/spec';
import { extruder } from '../shapes/library/artwork';
import { libraryShapeId } from '../shapes/registry';

/**
 * The design a visitor starts with, and gets back with "Start over". It is
 * not `defaultSpec`, which is the plain tag that fills the gaps in a design
 * that comes in incomplete.
 */
export function freshSpec(): LabelSpec {
  const spec = defaultSpec();
  return {
    ...spec,
    shape: { id: libraryShapeId(extruder.id), params: { size: 90 } },
    text: { ...spec.text, content: '3dtag.app', font: 'bungee', size: 23, height: 1, padding: 0 },
    hole: { ...spec.hole, anchor: 'top' },
    back: { ...spec.back, text: { ...spec.back.text, enabled: true }, qr: { ...spec.back.qr, enabled: true } },
  };
}

export const FRESH_COLOURS: DesignColours = { plate: '#28f064', text: null };

/** Both sides go through the same tidying first, so that only real differences count. */
const same = (a: unknown, b: unknown) => JSON.stringify(sanitizeSpec(a)) === JSON.stringify(sanitizeSpec(b));

export const hasFreshColours = (colours: DesignColours): boolean => colours.plate === FRESH_COLOURS.plate && colours.text === FRESH_COLOURS.text;

/** True for a design that is still exactly as it was handed out. */
export const isFresh = (spec: LabelSpec, colours: DesignColours): boolean => hasFreshColours(colours) && same(spec, freshSpec());

/**
 * True for an untouched design from before there was a `freshSpec`. It was
 * the plain default with a sample text in the visitor's language, and that
 * text and its font were stored next to the design as `seed`.
 */
export function isFormerFreshSpec(spec: LabelSpec, seed: unknown): boolean {
  const plain = defaultSpec();
  const { content, font } = (seed ?? {}) as { content?: unknown; font?: unknown };
  return same(spec, plain) || same(spec, { ...plain, text: { ...plain.text, content, font } });
}
