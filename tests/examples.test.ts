import { describe, expect, it } from 'vitest';
import { FONT_IDS } from '../src/fonts/catalog';
import { countOpenEdges } from '../src/geometry/solid';
import en from '../src/i18n/locales/en.json';
import { buildLabel } from '../src/model/build';
import { parseDocument } from '../src/model/document';
import { listCustomShapes } from '../src/shapes/registry';
import { EXAMPLES } from '../src/state/examples';
import { useStore } from '../src/state/store';
import { loadFont } from './helpers';

describe('the example designs', () => {
  it('each have a name', () => {
    expect(EXAMPLES.map((example) => example.id).sort()).toEqual(Object.keys(en.designs.examples.names).sort());
    expect(en.designs.examples.title).toBe('Example - {{name}}');
  });
  it.each(EXAMPLES)('$id opens as a new design, exactly as it was made, and can be printed', ({ document }) => {
    expect(parseDocument(document, FONT_IDS)).toMatchObject({ ok: true, shapeMissing: false, document });
    useStore.getState().setDesignId('someone-elses');
    expect(useStore.getState().loadDocument(document).ok).toBe(true);
    const { spec, colours, designId, notice } = useStore.getState();
    expect({ spec, colours, designId, notice }).toEqual({ spec: document.spec, colours: document.colours, designId: null, notice: null });
    const model = buildLabel(spec, loadFont(spec.text.font), { backFont: loadFont(spec.back.text.font) });
    for (const body of model.bodies) expect(countOpenEdges(body.triangles)).toBe(0);
    expect(model.missingGlyphs).toEqual([]);
    expect(model.issues).toEqual([]);
  });
  it('do not list a library shape under "My shapes" a second time', () => {
    useStore.getState().loadDocument(EXAMPLES.find((example) => example.id === 'site')!.document);
    expect(listCustomShapes().map((shape) => shape.name)).not.toContain('3d printing extruder');
  });
});
