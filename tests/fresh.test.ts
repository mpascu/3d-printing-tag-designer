import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLabel } from '../src/model/build';
import { parseDocument, toDocument } from '../src/model/document';
import { defaultSpec, sanitizeSpec, type LabelSpec } from '../src/model/spec';
import { artworkOf, listCustomShapes, listLibraryShapes } from '../src/shapes/registry';
import { FRESH_COLOURS, freshSpec, isFormerFreshSpec, isFresh } from '../src/state/fresh';
import { useStore } from '../src/state/store';
import { loadFont } from './helpers';

const NO_COLOURS = { plate: null, text: null };

describe('a fresh design', () => {
  beforeEach(() => useStore.getState().reset());

  it('is what the app starts with and what Start over gives back', () => {
    expect(useStore.getInitialState()).toMatchObject({ spec: freshSpec(), colours: FRESH_COLOURS });
    useStore.getState().setText({ content: 'Basil' });
    useStore.getState().setColour('plate', '#000000');
    useStore.getState().reset();
    expect(useStore.getState()).toMatchObject({ spec: freshSpec(), colours: FRESH_COLOURS });
  });
  it('is within the limits and uses a shape that comes with the app', () => {
    expect(sanitizeSpec(freshSpec())).toEqual(freshSpec());
    expect(listLibraryShapes('objects').map((s) => s.id)).toContain(freshSpec().shape.id);
    expect(listCustomShapes()).toEqual([]);
  });
  it('can be made, with nothing to warn about but the fine lines of its drawing', () => {
    const model = buildLabel(freshSpec(), loadFont('bungee'), { backFont: loadFont('poppins') });
    expect(model.issues.map((issue) => issue.code)).toEqual(['lines-too-thin']);
    expect(model.missingGlyphs).toEqual([]);
    expect(model.bodies.map((body) => body.name)).toContain('text');
  });
  it('takes its artwork along in a design document', () => {
    const document = toDocument(freshSpec(), FRESH_COLOURS);
    expect(document.artwork).toEqual(artworkOf(freshSpec().shape.id));
    expect(parseDocument(document)).toMatchObject({ ok: true, shapeMissing: false, document: { spec: freshSpec(), colours: FRESH_COLOURS } });
  });
  it('is told from an edited one', () => {
    expect(isFresh(freshSpec(), FRESH_COLOURS)).toBe(true);
    expect(isFresh({ ...freshSpec(), thickness: 4 }, FRESH_COLOURS)).toBe(false);
    expect(isFresh(freshSpec(), NO_COLOURS)).toBe(false);
    expect(isFresh(defaultSpec(), FRESH_COLOURS)).toBe(false);
  });
  it('gives way to the colours of a shape that has its own, unless a colour was picked', () => {
    useStore.getState().setShape('circle');
    expect(useStore.getState().colours).toEqual(FRESH_COLOURS);
    useStore.getState().setShape('sweater');
    expect(useStore.getState().colours).toEqual(NO_COLOURS);

    useStore.getState().reset();
    useStore.getState().setColour('plate', '#123456');
    useStore.getState().setShape('sweater');
    expect(useStore.getState().colours.plate).toBe('#123456');
  });
});

describe('a design from before', () => {
  const seed = { content: 'Titel | Zusatz', font: 'poppins' };
  const seeded = (): LabelSpec => ({ ...defaultSpec(), text: { ...defaultSpec().text, ...seed } });

  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  /** The design the app shows when this is what the browser kept. */
  async function restored(state: Record<string, unknown> | null) {
    const data = new Map(state ? [['tag-generator:v1', JSON.stringify({ state, version: 0 })]] : []);
    const localStorage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), removeItem: (key: string) => void data.delete(key) };
    vi.stubGlobal('localStorage', localStorage);
    vi.stubGlobal('window', { localStorage });
    const store = (await import('../src/state/store')).useStore.getState();
    return { spec: store.spec, colours: store.colours, stored: data.size };
  }

  it('is recognised when nobody touched it', () => {
    expect(isFormerFreshSpec(defaultSpec(), null)).toBe(true);
    expect(isFormerFreshSpec(defaultSpec(), seed)).toBe(true);
    expect(isFormerFreshSpec(seeded(), seed)).toBe(true);
    expect(isFormerFreshSpec(seeded(), null)).toBe(false);
    expect(isFormerFreshSpec({ ...seeded(), thickness: 4 }, seed)).toBe(false);
    for (const bad of ['x', {}, { content: 3, font: null }]) expect(isFormerFreshSpec(seeded(), bad)).toBe(false);
  });
  it('is not there on a first visit, which stores nothing', async () => {
    expect(await restored(null)).toEqual({ spec: freshSpec(), colours: FRESH_COLOURS, stored: 0 });
  });
  it('makes way for the fresh one when nobody touched it', async () => {
    expect(await restored({ spec: seeded(), seed, colours: NO_COLOURS })).toMatchObject({ spec: freshSpec(), colours: FRESH_COLOURS });
  });
  it.each([
    ['edited', { spec: { ...seeded(), thickness: 4 } }],
    ['saved', { designId: 'design-1' }],
    ['coloured', { colours: { plate: '#123456', text: null } }],
    ['used for a batch', { batch: { enabled: true, raw: 'Salt, Pepper' } }],
  ])('is kept when it was %s', async (_, patch) => {
    const state = { spec: seeded(), seed, colours: NO_COLOURS, ...patch };
    expect(await restored(state)).toMatchObject({ spec: state.spec, colours: state.colours });
  });
});
