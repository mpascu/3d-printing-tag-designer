import { describe, expect, it } from 'vitest';
import { BATCH_LIMIT, parseBatch, parseLines, slugify, uniqueFilenames } from '../src/model/text';

describe('parseLines', () => {
  it('returns one full-size line for plain text', () => {
    expect(parseLines('Kitchen')).toEqual([{ text: 'Kitchen', scale: 1 }]);
  });
  it('treats "|" as a half-size subtitle', () => {
    expect(parseLines('Title | Subtitle')).toEqual([
      { text: 'Title', scale: 1 },
      { text: 'Subtitle', scale: 0.5 },
    ]);
  });
  it('treats "//" as a second full-size line', () => {
    expect(parseLines('Garage // Tools')).toEqual([
      { text: 'Garage', scale: 1 },
      { text: 'Tools', scale: 1 },
    ]);
  });
  it('supports more than two lines and mixed separators', () => {
    expect(parseLines('A // B | c').map((l) => l.scale)).toEqual([1, 1, 0.5]);
  });
  it('drops empty lines and keeps the first line full size', () => {
    expect(parseLines(' | only ')).toEqual([{ text: 'only', scale: 1 }]);
    expect(parseLines('   ')).toEqual([]);
  });
});

describe('parseBatch', () => {
  it('splits on commas and newlines and trims', () => {
    expect(parseBatch('Salt, Pepper\nFlour ,, ').entries).toEqual(['Salt', 'Pepper', 'Flour']);
  });
  it('caps the list and reports it', () => {
    const many = Array.from({ length: BATCH_LIMIT + 5 }, (_, i) => `n${i}`).join(',');
    const result = parseBatch(many);
    expect(result.entries).toHaveLength(BATCH_LIMIT);
    expect(result.truncated).toBe(true);
  });
});

describe('file names', () => {
  it('slugifies text, including accents and other alphabets', () => {
    expect(slugify('Kitchen | Spices')).toBe('kitchen-spices');
    expect(slugify('Crème brûlée')).toBe('creme-brulee');
    expect(slugify('Ærø 12')).toBe('ærø-12');
    expect(slugify('!!!')).toBe('tag');
  });
  it('numbers repeated names', () => {
    expect(uniqueFilenames(['Salt', 'salt', 'Pepper', 'SALT'])).toEqual(['salt.stl', 'salt-2.stl', 'pepper.stl', 'salt-3.stl']);
  });
});
