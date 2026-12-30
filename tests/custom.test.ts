import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArtworkRecord } from '../src/shapes/artwork';

const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20">
  <rect x="0.5" y="0.5" width="39" height="19" fill="none" stroke="#000" stroke-width="1"/>
  <circle cx="8" cy="5" r="2"/>
</svg>`;
const ARTWORKS = 'tag-generator:artworks:v1';
const DESIGN = 'tag-generator:v1';

const record = (id: string, svg = SAMPLE): ArtworkRecord => ({ id, svg, name: `Shape ${id}`, size: { min: 20, max: 200, default: 84 }, holeAnchors: ['top'] });

/** A stand-in for the browser's storage. `room` is how many characters one entry may hold. */
function fakeStorage(initial: Record<string, string> = {}, room = Infinity) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (value.length > room) throw Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
      data.set(key, value);
    },
    removeItem: (key: string) => void data.delete(key),
  };
}

const stored = (storage: ReturnType<typeof fakeStorage>): { record: ArtworkRecord; usedAt: number }[] => JSON.parse(storage.data.get(ARTWORKS) ?? '[]');
const entries = (...ids: string[]) => JSON.stringify(ids.map((id, i) => ({ record: record(id), usedAt: i + 1 })));

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe('artwork kept in the browser', () => {
  it('is registered as soon as the shape registry is loaded', async () => {
    vi.stubGlobal('localStorage', fakeStorage({ [ARTWORKS]: entries('kept') }));
    const { hasShape, listCustomShapes, getShape } = await import('../src/shapes/registry');
    expect(hasShape('art:kept')).toBe(true);
    expect(getShape('art:kept')).toMatchObject({ name: 'Shape kept', group: 'custom' });
    expect(listCustomShapes().map((shape) => shape.id)).toEqual(['art:kept']);
  });

  it('loads with nothing to read where there is no browser storage, or where what is stored is damaged', async () => {
    vi.stubGlobal('localStorage', undefined);
    expect((await import('../src/shapes/custom')).storedArtworks()).toEqual([]);

    for (const damaged of ['{not json', '{"an":"object"}', '[null, 7, {"record": {"name": "no drawing"}}]']) {
      vi.resetModules();
      vi.stubGlobal('localStorage', fakeStorage({ [ARTWORKS]: damaged }));
      expect((await import('../src/shapes/custom')).storedArtworks()).toEqual([]);
      expect((await import('../src/shapes/registry')).listCustomShapes()).toEqual([]);
    }
  });

  it('forgets stored artwork that turns out not to be usable', async () => {
    const storage = fakeStorage({ [ARTWORKS]: JSON.stringify([{ record: record('blank', '<svg viewBox="0 0 1 1"></svg>'), usedAt: 1 }, { record: record('good'), usedAt: 2 }]) });
    vi.stubGlobal('localStorage', storage);
    const { hasShape } = await import('../src/shapes/registry');
    expect(hasShape('art:blank')).toBe(false);
    expect(hasShape('art:good')).toBe(true);
    expect(stored(storage).map((entry) => entry.record.id)).toEqual(['good']);
  });

  it('remembers when each artwork was last used', async () => {
    const storage = fakeStorage({ [ARTWORKS]: entries('a', 'b') });
    vi.stubGlobal('localStorage', storage);
    const { keepArtwork, touchArtwork } = await import('../src/shapes/custom');
    touchArtwork('a', 50);
    keepArtwork(record('c'), null, 60);
    expect(stored(storage).map((entry) => [entry.record.id, entry.usedAt])).toEqual([['a', 50], ['b', 2], ['c', 60]]);
  });

  it('holds the artwork of the open tag without listing it, one at a time', async () => {
    const storage = fakeStorage({ [ARTWORKS]: entries('mine') });
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage });
    const { registerArtwork } = await import('../src/shapes/registry');
    const { useStore } = await import('../src/state/store');
    const { specFromPreset } = await import('../src/model/presets');
    const first = registerArtwork(record('first'), { listed: false });
    const second = registerArtwork(record('second'), { listed: false });
    useStore.getState().startTag({ ...specFromPreset({}), shape: { id: first, params: {} } });
    expect(stored(storage).map((entry) => entry.record.id)).toEqual(['mine', 'first']);
    useStore.getState().setShape(second);
    useStore.getState().setShape('art:mine');
    useStore.getState().setShape(second);
    expect(stored(storage).map((entry) => entry.record.id)).toEqual(['mine', 'second']);

    vi.resetModules();
    const { hasShape, listCustomShapes } = await import('../src/shapes/registry');
    expect(hasShape('art:second')).toBe(true);
    expect(listCustomShapes().map((shape) => shape.id)).toEqual(['art:mine']);
    expect((await import('../src/state/store')).useStore.getState().spec.shape.id).toBe('art:second');
  });

  it('drops the least recently used artwork when a twenty-first is added', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => `a${i}`);
    const storage = fakeStorage({ [ARTWORKS]: entries(...ids) });
    vi.stubGlobal('localStorage', storage);
    const { keepArtwork } = await import('../src/shapes/custom');
    expect(keepArtwork(record('new'), null, 100)).toEqual(['a0']);
    expect(stored(storage).map((entry) => entry.record.id)).toEqual([...ids.slice(1), 'new']);
  });

  it('never drops the artwork of the current design', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => `a${i}`);
    const storage = fakeStorage({ [ARTWORKS]: entries(...ids) });
    vi.stubGlobal('localStorage', storage);
    const { keepArtwork } = await import('../src/shapes/custom');
    expect(keepArtwork(record('new'), 'a0', 100)).toEqual(['a1']);
    expect(stored(storage).map((entry) => entry.record.id)).toContain('a0');
  });

  it('keeps no more than 2 MB of artwork', async () => {
    const storage = fakeStorage();
    vi.stubGlobal('localStorage', storage);
    const { keepArtwork } = await import('../src/shapes/custom');
    const big = (id: string) => record(id, 'x'.repeat(190_000));
    const dropped = Array.from({ length: 11 }, (_, i) => keepArtwork(big(`b${i}`), null, i + 1)).flat();
    // Ten fit in 2 MB; the eleventh pushes the oldest out.
    expect(dropped).toEqual(['b0']);
    expect(stored(storage)).toHaveLength(10);
  });

  it('makes room when the browser is full, and gives up quietly when storage does not work at all', async () => {
    // Room for three of these and a little more; the fourth needs the oldest gone.
    const full = fakeStorage({ [ARTWORKS]: entries('a', 'b', 'c') }, entries('a', 'b', 'c').length + 50);
    vi.stubGlobal('localStorage', full);
    const custom = await import('../src/shapes/custom');
    expect(custom.keepArtwork(record('d'), null, 100)).toEqual(['a']);
    expect(stored(full).map((entry) => entry.record.id)).toEqual(['b', 'c', 'd']);

    vi.resetModules();
    const broken = { getItem: () => null, setItem: () => { throw new Error('Storage is switched off.'); }, removeItem: () => {} };
    vi.stubGlobal('localStorage', broken);
    const { keepArtwork, storedArtworks } = await import('../src/shapes/custom');
    expect(keepArtwork(record('x'), null, 1)).toEqual([]);
    expect(storedArtworks().map((r) => r.id)).toEqual(['x']);
  });
});

describe('a saved design that uses a custom shape', () => {
  const design = (shapeId: string) => JSON.stringify({ state: { spec: { version: 1, shape: { id: shapeId, params: { size: 120 } }, text: { content: 'Juan' } } }, version: 0 });
  /** The browser as the app finds it on a reload: the saved design is read through `window`. */
  const browserWith = (initial: Record<string, string>) => {
    const storage = fakeStorage(initial);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage });
  };

  it('is restored with that shape when its artwork is in the browser', async () => {
    browserWith({ [ARTWORKS]: entries('kept'), [DESIGN]: design('art:kept') });
    const { useStore } = await import('../src/state/store');
    expect(useStore.getState().spec.shape).toEqual({ id: 'art:kept', params: { size: 120 } });
    expect(useStore.getState().spec.text.content).toBe('Juan');
    expect(useStore.getState().notice).toBeNull();
  });

  it('is restored with the default shape, and a notice, when its artwork is gone', async () => {
    browserWith({ [DESIGN]: design('art:kept') });
    const { useStore, SHAPE_MISSING_NOTICE } = await import('../src/state/store');
    expect(useStore.getState().spec.shape.id).toBe('rectangle');
    expect(useStore.getState().spec.text.content).toBe('Juan');
    expect(useStore.getState().notice).toBe(SHAPE_MISSING_NOTICE);
  });

  it('gives no notice for an ordinary design', async () => {
    browserWith({ [DESIGN]: design('star') });
    const { useStore } = await import('../src/state/store');
    expect(useStore.getState().spec.shape.id).toBe('star');
    expect(useStore.getState().notice).toBeNull();
  });
});
