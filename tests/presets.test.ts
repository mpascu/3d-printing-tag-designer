import { describe, expect, it } from 'vitest';
import en from '../src/i18n/locales/en.json';
import { FONT_IDS } from '../src/fonts/catalog';
import { countOpenEdges } from '../src/geometry/solid';
import { buildLabel } from '../src/model/build';
import { BUILT_IN_PRESETS, sanitizePreset, specFromPreset } from '../src/model/presets';
import { defaultSpec, sanitizeSpec } from '../src/model/spec';
import { registerArtwork, unregisterArtwork } from '../src/shapes/registry';
import { loadFont } from './helpers';

const preset = (slug: string) => BUILT_IN_PRESETS.find((p) => p.slug === slug)!;

describe('presets', () => {
  it('are kept as they are by the check everything from outside goes through', () => {
    for (const { slug, defaults } of BUILT_IN_PRESETS) expect(sanitizePreset(defaults, FONT_IDS), slug).toEqual(defaults);
  });
  it('have a name and a hint in the language files', () => {
    const words = en.presets.names as Record<string, { name: string; hint: string }>;
    expect(Object.keys(words).sort()).toEqual(BUILT_IN_PRESETS.map((p) => p.slug).sort());
    for (const { slug, name, hint } of BUILT_IN_PRESETS) expect(words[slug]).toEqual({ name, hint });
  });
  it('set the figures asked for', () => {
    expect(specFromPreset(preset('keychain').defaults)).toMatchObject({ base: true, thickness: 1.8, text: { height: 0.6 }, hole: { enabled: true, style: 'loop' } });
    expect(specFromPreset(preset('t-shirt-stamp').defaults)).toMatchObject({ base: false, text: { height: 1 }, hole: { enabled: false }, border: { enabled: false }, mirror: false });
    expect(specFromPreset(preset('business-card').defaults).shape).toEqual({ id: 'rectangle', params: { width: 85, height: 55, cornerRadius: 3 } });
  });
  it('each make a tag that prints', () => {
    for (const { slug, defaults } of BUILT_IN_PRESETS) {
      const model = buildLabel(specFromPreset(defaults, { text: 'Luna' }), loadFont());
      expect(model.warnings, slug).toEqual([]);
      for (const body of model.bodies) expect(countOpenEdges(body.triangles), slug).toBe(0);
    }
  });
  it('drop what a preset may not have and bring values within the limits', () => {
    expect(
      sanitizePreset({ thickness: 99, text: { content: 'secret', height: -4, mode: 'nonsense' }, hole: { diameter: '3' }, back: { qr: { enabled: true } }, shape: { id: 'art:mine', params: {} }, extra: 1 }),
    ).toEqual({ thickness: 10, text: { height: 0.3, mode: 'raised' }, hole: { diameter: 3 } });
    for (const junk of [null, 3, 'x', []]) expect(sanitizePreset(junk)).toEqual({});
  });
  it('leave their own shape out when the tag is made from a drawing', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><circle cx="20" cy="20" r="15" fill="none" stroke="#000" stroke-width="2"/></svg>';
    const id = registerArtwork({ id: 'drawn', svg, name: 'Drawn', size: { min: 40, max: 160, default: 90 }, holeAnchors: ['top'] });
    const spec = specFromPreset(preset('tag').defaults, { shape: { id, params: { size: 90 } } });
    expect(spec.shape).toEqual({ id, params: { size: 90 } });
    // The preset's hole is on the left, which this shape does not offer.
    expect(spec.hole).toMatchObject({ enabled: true, anchor: 'top' });
    expect(spec.thickness).toBe(1.8);
    unregisterArtwork(id);
  });
});

describe('a tag without a base', () => {
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><circle cx="20" cy="20" r="15" fill="none" stroke="#000" stroke-width="2"/><circle cx="20" cy="20" r="4"/></svg>';
  const heights = (triangles: Float32Array) => {
    const z = [...triangles].filter((_, i) => i % 3 === 2);
    return [Math.min(...z), Math.max(...z)].map((v) => Number(v.toFixed(3)));
  };
  const bare = (patch: Record<string, unknown>) => sanitizeSpec({ ...defaultSpec(), base: false, ...patch });

  it('is only made when asked for', () => {
    expect(defaultSpec().base).toBe(true);
    const { base: _gone, ...before } = defaultSpec();
    expect(sanitizeSpec(before).base).toBe(true);
    expect(sanitizeSpec({ ...before, base: 'no' }).base).toBe(true);
  });
  it('is the drawing alone, from the bed up', () => {
    const id = registerArtwork({ id: 'stamp', svg: SVG, name: 'Stamp', size: { min: 40, max: 160, default: 80 }, holeAnchors: ['top'] });
    const spec = sanitizeSpec({ ...defaultSpec(), base: false, shape: { id, params: { size: 80 } }, text: { content: '', height: 1 }, hole: { enabled: true, style: 'loop' }, back: { qr: { enabled: true, content: 'https://3dtag.app' } } });
    const model = buildLabel(spec, loadFont());
    expect(model.bodies.map((b) => b.name)).toEqual(['text']);
    expect(heights(model.bodies[0].triangles)).toEqual([0, 1]);
    expect(countOpenEdges(model.bodies[0].triangles)).toBe(0);
    expect(model.size.z).toBe(1);
    // As wide as the drawing, not as the plate that is not there.
    expect(model.size.x).toBeLessThan(80);
    expect(model.warnings).toEqual([]);
    unregisterArtwork(id);
  });
  it('is the letters alone, whatever the text style was', () => {
    const model = buildLabel(bare({ text: { content: 'Hi', height: 1, mode: 'engraved' } }), loadFont());
    expect(model.bodies.map((b) => b.name)).toEqual(['text']);
    expect(heights(model.bodies[0].triangles)).toEqual([0, 1]);
    expect(model.overlay).toBeNull();
  });
  it('keeps its border as a ring', () => {
    const model = buildLabel(bare({ text: { content: '' }, border: { enabled: true, width: 2, height: 1.5 } }), loadFont());
    expect(model.bodies.map((b) => b.name)).toEqual(['plate']);
    expect(heights(model.bodies[0].triangles)).toEqual([0, 1.5]);
  });
  it('is the shape itself when there is nothing else to make', () => {
    const model = buildLabel(bare({ shape: { id: 'heart', params: { size: 50 } }, text: { content: '', height: 1 } }), loadFont());
    expect(model.bodies.map((b) => b.name)).toEqual(['text']);
    expect(heights(model.bodies[0].triangles)).toEqual([0, 1]);
    expect(model.size.x).toBeCloseTo(50);
  });
});
