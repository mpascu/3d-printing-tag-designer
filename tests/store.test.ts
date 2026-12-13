import { beforeEach, describe, expect, it } from 'vitest';
import { toDocument } from '../src/model/document';
import { defaultSpec } from '../src/model/spec';
import { hasShape, listCustomShapes, unregisterArtwork } from '../src/shapes/registry';
import { SHAPE_MISSING_NOTICE, useStore } from '../src/state/store';

describe('opening a design document', () => {
  const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20">
  <rect x="0.5" y="0.5" width="39" height="19" fill="none" stroke="#000" stroke-width="1"/>
  <circle cx="8" cy="5" r="2"/>
</svg>`;
  const artwork = { id: 'from-file', svg: SAMPLE, name: 'From a file', size: { min: 20, max: 200, default: 84 }, holeAnchors: ['top'] };
  const fileWith = (patch: Record<string, unknown> = {}) => {
    const spec = defaultSpec();
    spec.shape = { id: 'star', params: { size: 70, points: 6 } };
    spec.text.content = 'Basil | 2026';
    spec.text.mode = 'engraved';
    return { ...JSON.parse(JSON.stringify(toDocument(spec, { plate: '#c62828', text: null }))), ...patch };
  };

  beforeEach(() => {
    useStore.getState().reset();
    listCustomShapes().forEach((shape) => unregisterArtwork(shape.id));
  });

  it('loads the shape, text, settings and colours', () => {
    useStore.getState().setColour('text', '#00ff00');
    const opened = useStore.getState().loadDocument(fileWith());
    expect(opened.ok).toBe(true);
    const { spec, colours, notice } = useStore.getState();
    expect(spec.shape).toEqual({ id: 'star', params: { size: 70, points: 6 } });
    expect(spec.text).toMatchObject({ content: 'Basil | 2026', mode: 'engraved' });
    expect(colours).toEqual({ plate: '#c62828', text: null });
    expect(notice).toBeNull();
  });

  it('adds the custom shape a document brings, and selects it', () => {
    const file = fileWith({ artwork });
    file.spec.shape = { id: 'art:from-file', params: { size: 110 } };
    expect(useStore.getState().loadDocument(file).ok).toBe(true);
    expect(useStore.getState().spec.shape).toEqual({ id: 'art:from-file', params: { size: 110 } });
    expect(hasShape('art:from-file')).toBe(true);
    expect(listCustomShapes().map((shape) => shape.name)).toEqual(['From a file']);
    // The shape is there to go back to after trying another.
    useStore.getState().setShape('circle');
    useStore.getState().setShape('art:from-file');
    expect(useStore.getState().spec.shape).toEqual({ id: 'art:from-file', params: { size: 110 } });
  });

  it('shows the opened tag rather than a batch', () => {
    useStore.getState().setBatch({ enabled: true, raw: 'Salt, Pepper' });
    useStore.getState().loadDocument(fileWith());
    expect(useStore.getState().batch).toEqual({ enabled: false, raw: 'Salt, Pepper' });
  });

  it('changes nothing when the document is refused, and says why', () => {
    useStore.getState().setText({ content: 'Keep me' });
    const before = useStore.getState();
    for (const [input, reason] of [
      [{ some: 'json' }, 'not-a-design'],
      [fileWith({ version: 7 }), 'newer-version'],
      [fileWith({ artwork: { ...artwork, svg: '<svg></svg>' } }), 'bad-artwork'],
    ] as const) {
      expect(useStore.getState().loadDocument(input)).toMatchObject({ ok: false, reason });
      expect(useStore.getState().spec).toBe(before.spec);
      expect(useStore.getState().colours).toBe(before.colours);
    }
    expect(listCustomShapes()).toEqual([]);
  });

  it('opens with the default shape and a notice when a custom shape comes without its artwork', () => {
    const file = fileWith();
    file.spec.shape = { id: 'art:elsewhere', params: { size: 90 } };
    expect(useStore.getState().loadDocument(file)).toMatchObject({ ok: true, shapeMissing: true });
    expect(useStore.getState().spec.shape.id).toBe('rectangle');
    expect(useStore.getState().spec.text.content).toBe('Basil | 2026');
    expect(useStore.getState().notice).toBe(SHAPE_MISSING_NOTICE);
    useStore.getState().setNotice(null);
    expect(useStore.getState().notice).toBeNull();
  });

  it('tracks designId across save, open, file import and Start over', () => {
    expect(useStore.getState().designId).toBeNull();
    useStore.getState().setDesignId('design-1');
    expect(useStore.getState().designId).toBe('design-1');

    // Importing a file clears designId so saving later creates a new saved design.
    useStore.getState().loadDocument(fileWith());
    expect(useStore.getState().designId).toBeNull();

    // Opening a saved design sets its designId.
    useStore.getState().loadDocument(fileWith(), { designId: 'design-2' });
    expect(useStore.getState().designId).toBe('design-2');

    // A refused document leaves designId untouched.
    expect(useStore.getState().loadDocument({ bad: true }).ok).toBe(false);
    expect(useStore.getState().designId).toBe('design-2');

    // Start over clears designId.
    useStore.getState().reset();
    expect(useStore.getState().designId).toBeNull();
  });
});

describe('shapes that switch a hanging loop on', () => {
  beforeEach(() => useStore.getState().reset());
  const hole = () => useStore.getState().spec.hole;

  it('gives the sweater a loop the first time it is picked', () => {
    useStore.getState().setShape('sweater');
    expect(hole()).toMatchObject({ enabled: true, style: 'loop', anchor: 'top' });
  });

  it('puts the hole back as it was when another shape is picked', () => {
    useStore.getState().setShape('sweater');
    useStore.getState().setShape('rectangle');
    expect(hole()).toMatchObject({ enabled: false, style: 'inside' });
  });

  it('keeps a hole style the user chose on the sweater', () => {
    useStore.getState().setShape('sweater');
    useStore.getState().setHole({ style: 'inside' });
    useStore.getState().setShape('rectangle');
    expect(hole()).toMatchObject({ enabled: true, style: 'inside' });
  });

  it('remembers that the loop was switched off on the sweater', () => {
    useStore.getState().setShape('sweater');
    useStore.getState().setHole({ enabled: false });
    useStore.getState().setShape('rectangle');
    useStore.getState().setShape('sweater');
    expect(hole().enabled).toBe(false);
  });
});
