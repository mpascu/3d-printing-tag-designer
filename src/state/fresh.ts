import { FONT_IDS, FONTS, type FontEntry } from '../fonts/catalog';
import i18n from '../i18n';
import { DEFAULT_FONT, defaultSpec, MAX_TEXT_LENGTH, sanitizeSpec, type LabelSpec } from '../model/spec';

/**
 * A fresh design shows a sample text so there is something to look at. The
 * sample is in the visitor's language, and for a language written in Cyrillic
 * it is set in a font that has those letters, which the default font has not.
 *
 * What was put in is remembered as the `Seed`, so that a design nobody has
 * touched yet can be told from one that has been edited, and its sample
 * swapped when the language changes.
 */
export interface Seed {
  content: string;
  font: string;
}

const CYRILLIC = /[\u0400-\u04FF]/;

export function freshSeed(fonts: readonly FontEntry[] = FONTS): Seed {
  const content = i18n.t('text.sample');
  const font = CYRILLIC.test(content) ? (fonts.find((f) => f.cyrillic)?.id ?? DEFAULT_FONT) : DEFAULT_FONT;
  return { content, font };
}

export function seededSpec(seed: Seed): LabelSpec {
  const spec = defaultSpec();
  return { ...spec, text: { ...spec.text, content: seed.content, font: seed.font } };
}

/** Both sides go through the same tidying first, so that only real differences count. */
const same = (a: LabelSpec, b: LabelSpec) => JSON.stringify(sanitizeSpec(a)) === JSON.stringify(sanitizeSpec(b));

/** True for a design that is still exactly as it was handed out: the plain default, or the default with `seed` in it. */
export function isFreshSpec(spec: LabelSpec, seed: Seed | null): boolean {
  return same(spec, defaultSpec()) || (seed !== null && same(spec, seededSpec(seed)));
}

/** A seed read back from storage, or null when what was stored is not one. */
export function cleanSeed(value: unknown): Seed | null {
  const seed = value as Partial<Seed> | null;
  if (typeof seed !== 'object' || seed === null) return null;
  if (typeof seed.content !== 'string' || seed.content.length > MAX_TEXT_LENGTH) return null;
  if (typeof seed.font !== 'string' || !FONT_IDS.includes(seed.font)) return null;
  return { content: seed.content, font: seed.font };
}
