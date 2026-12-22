import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { FontEntry } from '../src/fonts/catalog';
import i18n, { startLanguage } from '../src/i18n';
import { DEFAULT_FONT, defaultSpec } from '../src/model/spec';
import { cleanSeed, freshSeed, isFreshSpec, seededSpec } from '../src/state/fresh';
import { useStore } from '../src/state/store';

const FONTS_WITH_CYRILLIC: FontEntry[] = [
  { id: 'poppins', name: 'Poppins', style: 'sans' },
  { id: 'roboto', name: 'Roboto', style: 'sans', cyrillic: true },
  { id: 'lora', name: 'Lora', style: 'serif', cyrillic: true },
];

describe('a fresh design', () => {
  beforeEach(async () => {
    // Languages get their sample text here; the real files come later and are not needed.
    i18n.addResourceBundle('de', 'translation', { text: { sample: 'Titel | Text' } }, true, true);
    i18n.addResourceBundle('ru', 'translation', { text: { sample: 'Имя | Подпись' } }, true, true);
    await startLanguage('en');
    useStore.getState().reset();
  });
  afterAll(async () => {
    await startLanguage('en');
    useStore.getState().reset();
  });

  it('is the default design in English', () => {
    expect(freshSeed()).toEqual({ content: defaultSpec().text.content, font: DEFAULT_FONT });
    expect(seededSpec(freshSeed())).toEqual(defaultSpec());
  });
  it('carries the sample text of the language in use', async () => {
    await startLanguage('de');
    expect(freshSeed()).toEqual({ content: 'Titel | Text', font: DEFAULT_FONT });
  });
  it('uses a font that has the letters when the sample is in Cyrillic', async () => {
    await startLanguage('ru');
    expect(freshSeed(FONTS_WITH_CYRILLIC)).toEqual({ content: 'Имя | Подпись', font: 'roboto' });
    // With no such font it still starts, in the default one.
    expect(freshSeed(FONTS_WITH_CYRILLIC.slice(0, 1))).toEqual({ content: 'Имя | Подпись', font: DEFAULT_FONT });
  });
  it('tells an untouched design from an edited one', () => {
    const seed = { content: 'Titel | Text', font: DEFAULT_FONT };
    expect(isFreshSpec(defaultSpec(), null)).toBe(true);
    expect(isFreshSpec(defaultSpec(), seed)).toBe(true);
    expect(isFreshSpec(seededSpec(seed), seed)).toBe(true);
    expect(isFreshSpec(seededSpec(seed), null)).toBe(false);
    expect(isFreshSpec({ ...seededSpec(seed), thickness: 4 }, seed)).toBe(false);
    const retyped = seededSpec(seed);
    retyped.text.content = 'Anna';
    expect(isFreshSpec(retyped, seed)).toBe(false);
  });
  it('only accepts a stored seed that makes sense', () => {
    expect(cleanSeed({ content: 'Titel | Text', font: 'poppins' })).toEqual({ content: 'Titel | Text', font: 'poppins' });
    for (const bad of [null, undefined, 'x', {}, { content: 3, font: 'poppins' }, { content: 'a', font: 'no-such-font' }, { content: 'x'.repeat(300), font: 'poppins' }]) {
      expect(cleanSeed(bad)).toBeNull();
    }
  });
});

describe('the design on screen', () => {
  beforeEach(async () => {
    i18n.addResourceBundle('de', 'translation', { text: { sample: 'Titel | Text' } }, true, true);
    i18n.addResourceBundle('fr', 'translation', { text: { sample: 'Titre | Texte' } }, true, true);
    await startLanguage('en');
    useStore.getState().reset();
  });
  afterAll(async () => {
    await startLanguage('en');
    useStore.getState().reset();
  });

  it('starts over in the language in use', async () => {
    await startLanguage('de');
    useStore.getState().setText({ content: 'Basilikum' });
    useStore.getState().reset();
    expect(useStore.getState().spec.text.content).toBe('Titel | Text');
    expect(useStore.getState().seed).toEqual({ content: 'Titel | Text', font: DEFAULT_FONT });
  });
  it('swaps an untouched sample when the language changes', async () => {
    await startLanguage('de');
    useStore.getState().reseed();
    expect(useStore.getState().spec.text.content).toBe('Titel | Text');
    await startLanguage('fr');
    useStore.getState().reseed();
    expect(useStore.getState().spec.text.content).toBe('Titre | Texte');
  });
  it('leaves an edited design alone when the language changes', async () => {
    useStore.getState().setText({ content: 'Basil' });
    await startLanguage('de');
    useStore.getState().reseed();
    expect(useStore.getState().spec.text.content).toBe('Basil');

    useStore.getState().reset();
    useStore.getState().setThickness(4);
    await startLanguage('fr');
    useStore.getState().reseed();
    expect(useStore.getState().spec.text.content).toBe('Titel | Text');
    expect(useStore.getState().spec.thickness).toBe(4);
  });
  it('leaves a saved design alone even when it looks untouched', async () => {
    useStore.getState().setDesignId('design-1');
    await startLanguage('de');
    useStore.getState().reseed();
    expect(useStore.getState().spec.text.content).toBe(defaultSpec().text.content);
    expect(useStore.getState().designId).toBe('design-1');
  });
});
