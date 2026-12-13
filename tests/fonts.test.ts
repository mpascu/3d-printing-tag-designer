import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FONT_STYLES, FONTS } from '../src/fonts/catalog';
import { isTypeface, textContours } from '../src/fonts/typeface';
import { loadFont } from './helpers';

describe('font catalogue', () => {
  it('lists exactly the typeface files that are bundled', () => {
    const files = readdirSync('public/fonts').filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', '')).sort();
    expect(FONTS.map((f) => f.id).sort()).toEqual(files);
  });
  it('puts every font in a picker group', () => {
    const groups = FONT_STYLES.map((g) => g.style);
    for (const font of FONTS) expect(groups, font.id).toContain(font.style);
  });
  it('can draw letters and digits in every font', () => {
    for (const font of FONTS) {
      const face = loadFont(font.id);
      expect(isTypeface(face), font.id).toBe(true);
      expect(textContours(face, 'Tag 42', 10).length, font.id).toBeGreaterThanOrEqual(5);
    }
  });
});
