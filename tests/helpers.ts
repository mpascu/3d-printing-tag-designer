import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Typeface } from '../src/fonts/typeface';

const cache = new Map<string, Typeface>();

/** Loads one of the bundled typeface files straight from public/fonts. */
export function loadFont(id = 'poppins'): Typeface {
  let font = cache.get(id);
  if (!font) {
    const path = fileURLToPath(new URL(`../public/fonts/${id}.json`, import.meta.url));
    font = JSON.parse(readFileSync(path, 'utf8')) as Typeface;
    cache.set(id, font);
  }
  return font;
}
