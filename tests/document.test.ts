import { afterEach, describe, expect, it } from 'vitest';
import { buildLabel } from '../src/model/build';
import { parseDocument, toDocument } from '../src/model/document';
import { defaultSpec, LIMITS, sanitizeSpec, type LabelSpec } from '../src/model/spec';
import type { ArtworkRecord } from '../src/shapes/artwork';
import { customShapeId, defaultParams, hasShape, registerArtwork, unregisterArtwork } from '../src/shapes/registry';
import { loadFont } from './helpers';

// A 40 × 20 frame drawn as a 1-wide line, a dot, and a marked name area.
const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20">
  <rect x="0.5" y="0.5" width="39" height="19" fill="none" stroke="#000" stroke-width="1"/>
  <circle cx="8" cy="5" r="2"/>
  <rect id="text" x="14" y="10" width="20" height="6"/>
</svg>`;

const ART: ArtworkRecord = { id: 'sample-art', svg: SAMPLE, name: 'Sample', size: { min: 20, max: 200, default: 84 }, holeAnchors: ['top'] };
const ART_SHAPE = customShapeId(ART.id);
const NO_COLOURS = { plate: null, text: null };

const specFor = (shapeId: string, patch: (s: LabelSpec) => void = () => {}): LabelSpec => {
  const spec = defaultSpec();
  spec.shape = { id: shapeId, params: defaultParams(shapeId) };
  patch(spec);
  return sanitizeSpec(spec);
};

/** What a design file holds once it has been written and read back. */
const throughFile = (document: unknown): unknown => JSON.parse(JSON.stringify(document));

afterEach(() => unregisterArtwork(ART_SHAPE));

describe('toDocument', () => {
  it('writes the marker, version, settings and colours for a built-in shape, and nothing else', () => {
    const spec = specFor('star');
    const document = toDocument(spec, NO_COLOURS);
    expect(document).toEqual({ format: '3dtag-design', version: 1, spec, colours: { plate: null, text: null } });
    expect(Object.keys(document).sort()).toEqual(['colours', 'format', 'spec', 'version']);
  });

  it('records a colour that was never picked as unset', () => {
    expect(toDocument(defaultSpec(), { plate: '#FF8800', text: null }).colours).toEqual({ plate: '#ff8800', text: null });
  });

  it('includes the artwork and its options for a custom shape', () => {
    registerArtwork(ART);
    const document = toDocument(specFor(ART_SHAPE), NO_COLOURS);
    expect(document.artwork).toEqual(ART);
    expect(document.spec.shape.id).toBe('art:sample-art');
  });

  it('keeps a name when one is given', () => {
    expect(toDocument(defaultSpec(), NO_COLOURS, '  Spice rack  ').name).toBe('Spice rack');
  });
});

describe('parseDocument', () => {
  const valid = () => throughFile(toDocument(specFor('star'), { plate: '#112233', text: null })) as Record<string, unknown>;

  it('reads back what toDocument wrote', () => {
    const parsed = parseDocument(valid());
    expect(parsed).toMatchObject({ ok: true, shapeMissing: false });
    if (parsed.ok) {
      expect(parsed.document.spec).toEqual(specFor('star'));
      expect(parsed.document.colours).toEqual({ plate: '#112233', text: null });
    }
  });

  it('clamps numbers, replaces an unknown font and drops a colour that is not a hex colour', () => {
    const file = valid();
    file.spec = { ...(file.spec as LabelSpec), thickness: 999, text: { ...(file.spec as LabelSpec).text, font: 'comic' } };
    file.colours = { plate: 'red', text: '#ABCDEF' };
    const parsed = parseDocument(file, ['poppins']);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.document.spec.thickness).toBe(LIMITS.thickness.max);
      expect(parsed.document.spec.text.font).toBe('poppins');
      expect(parsed.document.colours).toEqual({ plate: null, text: '#abcdef' });
    }
  });

  it('refuses anything that is not a design document', () => {
    for (const input of [null, 'text', [], {}, { format: 'something-else', version: 1 }, { ...valid(), version: '1' }, { ...valid(), version: 0 }]) {
      expect(parseDocument(input)).toEqual({ ok: false, reason: 'not-a-design', message: 'This file is not a design file.' });
    }
  });

  it('refuses a newer format version', () => {
    expect(parseDocument({ ...valid(), version: 2 })).toEqual({
      ok: false,
      reason: 'newer-version',
      message: 'This design file needs a newer version of the app.',
    });
  });

  it('refuses artwork that cannot be used, and says why', () => {
    const withArtwork = (svg: unknown) => ({ ...throughFile(toDocument(specFor('star'), NO_COLOURS)) as object, artwork: { ...ART, svg } });
    const empty = parseDocument(withArtwork('<svg viewBox="0 0 1 1"></svg>'));
    expect(empty).toMatchObject({ ok: false, reason: 'bad-artwork' });
    expect(!empty.ok && empty.message).toMatch(/could not be used.*no artwork/i);
    expect(!empty.ok && empty.artworkProblem).toBe('empty');
    const large = parseDocument(withArtwork(SAMPLE.replace('</svg>', `<!--${'x'.repeat(210 * 1024)}--></svg>`)));
    expect(!large.ok && large.message).toMatch(/could not be used.*too large/i);
    expect(!large.ok && large.artworkProblem).toBe('too-large');
    const notADesign = parseDocument({ nothing: true });
    expect(!notADesign.ok && notADesign.artworkProblem).toBeUndefined();
    expect(parseDocument(withArtwork(42))).toMatchObject({ ok: false, reason: 'bad-artwork' });
  });

  it('accepts a custom shape that brings its artwork, without adding it to the registry', () => {
    registerArtwork(ART);
    const file = throughFile(toDocument(specFor(ART_SHAPE, (s) => { s.shape.params.size = 120; }), NO_COLOURS));
    unregisterArtwork(ART_SHAPE);

    const parsed = parseDocument(file);
    expect(parsed).toMatchObject({ ok: true, shapeMissing: false });
    if (parsed.ok) {
      expect(parsed.document.spec.shape).toEqual({ id: ART_SHAPE, params: { size: 120 } });
      expect(parsed.document.artwork).toEqual(ART);
    }
    expect(hasShape(ART_SHAPE)).toBe(false);
  });

  it('names the artwork after its drawing when the file gives it no usable id', () => {
    registerArtwork(ART);
    const file = throughFile(toDocument(specFor(ART_SHAPE), NO_COLOURS)) as { artwork: Record<string, unknown> };
    unregisterArtwork(ART_SHAPE);
    file.artwork.id = '../../etc';
    const parsed = parseDocument(file);
    expect(parsed.ok && parsed.document.artwork?.id).toMatch(/^[0-9a-f]{16}$/);
    expect(parsed.ok && parsed.document.spec.shape.id).toBe(`art:${parsed.ok && parsed.document.artwork?.id}`);
  });

  it('falls back to the default shape, and says so, when a custom shape comes without its artwork', () => {
    const file = valid();
    file.spec = { ...(file.spec as LabelSpec), shape: { id: 'art:gone', params: { size: 90 } } };
    const parsed = parseDocument(file);
    expect(parsed).toMatchObject({ ok: true, shapeMissing: true });
    expect(parsed.ok && parsed.document.spec.shape.id).toBe('rectangle');
    expect(parsed.ok && parsed.document.artwork).toBeUndefined();
  });

  it('leaves out artwork that the design does not use', () => {
    const parsed = parseDocument({ ...valid(), artwork: ART });
    expect(parsed.ok && parsed.document.spec.shape.id).toBe('star');
    expect(parsed.ok && 'artwork' in parsed.document).toBe(false);
  });
});

describe('a design written to a file and read back', () => {
  const font = loadFont('poppins');

  it('gives the same tag for a built-in shape', () => {
    const spec = specFor('star', (s) => { s.hole.enabled = true; s.text.mode = 'engraved'; s.text.content = 'Basil | 2026'; s.thickness = 2.4; });
    const colours = { plate: '#c62828', text: '#ffffff' };
    const parsed = parseDocument(throughFile(toDocument(spec, colours)), ['poppins']);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.document.spec).toEqual(spec);
    expect(parsed.document.colours).toEqual(colours);
    expect(buildLabel(parsed.document.spec, font).size).toEqual(buildLabel(spec, font).size);
  });

  it('gives the same tag for a shape with artwork, in a session that has never seen the artwork', () => {
    registerArtwork(ART);
    const spec = specFor(ART_SHAPE, (s) => { s.shape.params.size = 96; s.text.content = 'Juan'; s.hole.enabled = true; });
    const original = buildLabel(spec, font);
    const file = throughFile(toDocument(spec, NO_COLOURS));
    unregisterArtwork(ART_SHAPE);

    const parsed = parseDocument(file, ['poppins']);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.document.spec).toEqual(spec);
    expect(registerArtwork(parsed.document.artwork!)).toBe(ART_SHAPE);
    const rebuilt = buildLabel(parsed.document.spec, font);
    expect(rebuilt.size).toEqual(original.size);
    expect(rebuilt.bodies.map((body) => body.triangles.length)).toEqual(original.bodies.map((body) => body.triangles.length));
    expect(original.size.x).toBeCloseTo(96, 1);
  });
});
