import { describe, expect, it } from 'vitest';
import type { FontEntry } from '../src/fonts/catalog';
import { candidateFonts, findCoveringFont, LATIN_TRIES } from '../src/fonts/coverage';
import type { Typeface } from '../src/fonts/typeface';
import { loadFont } from './helpers';

const LIST: FontEntry[] = [
  { id: 'poppins', name: 'Poppins', style: 'sans' },
  { id: 'open-sans', name: 'Open Sans', style: 'sans', cyrillic: true },
  { id: 'roboto', name: 'Roboto', style: 'sans', cyrillic: true },
  { id: 'lato', name: 'Lato', style: 'sans' },
  { id: 'raleway', name: 'Raleway', style: 'sans' },
  { id: 'nunito', name: 'Nunito', style: 'sans' },
  { id: 'oswald', name: 'Oswald', style: 'sans' },
  { id: 'lora', name: 'Lora', style: 'serif', cyrillic: true },
];

describe('fonts worth trying when characters are missing', () => {
  it('are the Cyrillic ones for Cyrillic characters', () => {
    expect(candidateFonts(['П', 'р'], 'poppins', LIST)).toEqual(['open-sans', 'roboto', 'lora']);
    expect(candidateFonts(['П'], 'roboto', LIST)).toEqual(['open-sans', 'lora']);
    // Cyrillic fonts have Latin letters too, so a mix of the two is theirs as well.
    expect(candidateFonts(['П', 'ł'], 'poppins', LIST)).toEqual(['open-sans', 'roboto', 'lora']);
  });
  it('are the first few in the list for Latin characters', () => {
    expect(LATIN_TRIES).toBe(6);
    expect(candidateFonts(['ł', 'ř'], 'lato', LIST)).toEqual(['poppins', 'open-sans', 'roboto', 'raleway', 'nunito', 'oswald']);
  });
  it('are none for anything else, or for nothing missing', () => {
    expect(candidateFonts(['日', '本'], 'poppins', LIST)).toEqual([]);
    expect(candidateFonts(['П', '日'], 'poppins', LIST)).toEqual([]);
    expect(candidateFonts(['\u2764'], 'poppins', LIST)).toEqual([]);
    expect(candidateFonts([], 'poppins', LIST)).toEqual([]);
  });
});

describe('finding a font that can draw a text', () => {
  const faces: Record<string, Typeface> = { poppins: loadFont('poppins'), lato: loadFont('lato'), 'droid-sans': loadFont('droid-sans') };
  const loaded: string[] = [];
  const load = async (id: string) => {
    loaded.push(id);
    if (!faces[id]) throw new Error('offline');
    return faces[id];
  };

  it('takes the first one that has every character', async () => {
    loaded.length = 0;
    expect(await findCoveringFont('Привет', ['poppins', 'droid-sans', 'lato'], load)).toBe('droid-sans');
    // It stops at the first that works.
    expect(loaded).toEqual(['poppins', 'droid-sans']);
  });
  it('skips a font that will not load', async () => {
    expect(await findCoveringFont('Привет', ['missing-font', 'droid-sans'], load)).toBe('droid-sans');
  });
  it('gives up when none has them', async () => {
    expect(await findCoveringFont('Привет', ['poppins', 'lato'], load)).toBeNull();
    expect(await findCoveringFont('Привет', [], load)).toBeNull();
    expect(await findCoveringFont('Привет', ['missing-font'], load)).toBeNull();
  });
});
