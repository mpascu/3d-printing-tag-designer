import { FONTS, type FontEntry } from './catalog';
import { missingGlyphs, type Typeface } from './typeface';

/**
 * Helps a visitor whose text has characters the chosen font cannot draw:
 * which other fonts are worth trying, and which of them really has every
 * character. Only a font's file says what it can draw, and the files are too
 * large to fetch them all, so the list of candidates is kept short.
 */
const CYRILLIC = /[\u0400-\u04FF]/;
/** Latin in the wide sense: accented letters, and the punctuation and currency signs that go with them. */
const LATIN = /[\u0000-\u024F\u1E00-\u1EFF\u2000-\u20CF]/;
/** How many fonts are tried for characters that most of the fonts have. */
export const LATIN_TRIES = 6;

/**
 * The fonts to try, best first, for a text with these characters missing.
 * Cyrillic characters go to the fonts known to have Cyrillic. Accented Latin
 * letters and symbols go to the first few fonts in the list, which have the
 * widest coverage. Any other script has no font here, so nothing is offered.
 */
export function candidateFonts(missing: readonly string[], current: string, fonts: readonly FontEntry[] = FONTS): string[] {
  if (missing.length === 0 || !missing.every((char) => CYRILLIC.test(char) || LATIN.test(char))) return [];
  const others = fonts.filter((font) => font.id !== current);
  if (missing.some((char) => CYRILLIC.test(char))) return others.filter((font) => font.cyrillic).map((font) => font.id);
  return others.slice(0, LATIN_TRIES).map((font) => font.id);
}

/** The first of the candidates that can draw the whole text, or null. A font that will not load is passed over. */
export async function findCoveringFont(text: string, candidates: readonly string[], load: (id: string) => Promise<Typeface>): Promise<string | null> {
  for (const id of candidates) {
    try {
      if (missingGlyphs(await load(id), text).length === 0) return id;
    } catch {
      // Try the next one.
    }
  }
  return null;
}
