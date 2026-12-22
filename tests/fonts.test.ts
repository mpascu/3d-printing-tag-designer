import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FONT_STYLES, FONTS } from '../src/fonts/catalog';
import { isTypeface, missingGlyphs, textContours } from '../src/fonts/typeface';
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

describe('characters a font cannot draw', () => {
  const poppins = loadFont('poppins');

  it('are reported once each, in the order they appear', () => {
    expect(missingGlyphs(poppins, 'Tag 42')).toEqual([]);
    expect(missingGlyphs(poppins, 'Привет, мир')).toEqual(['П', 'р', 'и', 'в', 'е', 'т', 'м']);
    expect(missingGlyphs(loadFont('helvetiker'), 'Åse')).toEqual(['Å']);
    expect(missingGlyphs(poppins, '')).toEqual([]);
  });
  it('do not include spaces of any kind, which are drawn as a space', () => {
    // A narrow no-break space is what French puts before "!" and "?"; no bundled font has one.
    expect(poppins.glyphs['\u202f']).toBeUndefined();
    expect(missingGlyphs(poppins, 'Prénom\u00a0:\u202f!')).toEqual([]);
    expect(textContours(poppins, 'a\u202fb', 10)).toEqual(textContours(poppins, 'a b', 10));
    expect(textContours(poppins, 'a\tb', 10)).toEqual(textContours(poppins, 'a b', 10));
  });
  it('do not include an accent typed apart from its letter, which is drawn as the accented letter', () => {
    expect(poppins.glyphs['\u0301']).toBeUndefined();
    expect(missingGlyphs(poppins, 'cafe\u0301')).toEqual([]);
    expect(textContours(poppins, 'cafe\u0301', 10)).toEqual(textContours(poppins, 'café', 10));
    // An accent with no letter of its own to join is still missing.
    expect(missingGlyphs(poppins, 'x\u0301')).toEqual(['\u0301']);
  });
  it('do not include characters that are invisible by nature, which are left out', () => {
    expect(missingGlyphs(poppins, 'a\u200bb\ufe0f')).toEqual([]);
    expect(textContours(poppins, 'a\u200bb\ufe0f', 10)).toEqual(textContours(poppins, 'ab', 10));
    expect(missingGlyphs(poppins, '\u2764\ufe0f')).toEqual(['\u2764']);
  });
});

describe('Cyrillic', () => {
  const ALPHABETS = 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюяҐЄІЇґєії';

  it('is flagged on exactly the fonts that draw all of Russian and Ukrainian', () => {
    for (const font of FONTS) expect(missingGlyphs(loadFont(font.id), ALPHABETS).length === 0, font.id).toBe(font.cyrillic === true);
    expect(FONTS.filter((font) => font.cyrillic).length).toBeGreaterThanOrEqual(10);
  });
  it('sits on the same baseline and at the same size as the Latin it was added to', () => {
    for (const font of FONTS.filter((f) => f.cyrillic)) {
      const face = loadFont(font.id);
      const top = (char: string) => Math.max(...textContours(face, char, 10).flat().map((p) => p.y));
      const bottom = (char: string) => Math.min(...textContours(face, char, 10).flat().map((p) => p.y));
      // "Н" is drawn like "H", and "о" like "o", in every typeface: same height, same foot.
      expect(top('Н'), `${font.id} cap height`).toBeCloseTo(top('H'), 0);
      expect(bottom('Н'), `${font.id} baseline`).toBeCloseTo(bottom('H'), 0);
      expect(top('о') - bottom('о'), `${font.id} x-height`).toBeCloseTo(top('o') - bottom('o'), 0);
      expect(face.glyphs['Н'].ha, `${font.id} width`).toBeGreaterThan(0);
    }
  });
});

