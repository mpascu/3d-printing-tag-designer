import { describe, expect, it } from 'vitest';
import { bounds, distanceToBoundary, isSimple, pointInPolygon, signedArea } from '../src/geometry/polygon';
import { countOpenEdges } from '../src/geometry/solid';
import { buildLabel, ISSUE_TEXT } from '../src/model/build';
import { defaultSpec, sanitizeSpec, type LabelSpec } from '../src/model/spec';
import { artworkShape, artworkTextSlot, checkArtwork, cleanArtworkRecord } from '../src/shapes/artwork';
import { defaultParams, getShape, registerArtwork, unregisterArtwork } from '../src/shapes/registry';
import { loadFont } from './helpers';

// A 40 × 20 frame drawn as a 1-wide line, a dot, and a marked name area.
const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20">
  <rect x="0.5" y="0.5" width="39" height="19" fill="none" stroke="#000" stroke-width="1"/>
  <circle cx="8" cy="5" r="2"/>
  <rect id="text" x="14" y="10" width="20" height="6"/>
</svg>`;

const sample = artworkShape({ id: 'sample', name: 'Sample', svg: SAMPLE, size: { min: 20, max: 200, default: 84 }, holeAnchors: ['top'] });

describe('artworkShape', () => {
  it('describes itself like any other shape', () => {
    expect(sample.group).toBe('artwork');
    expect(sample.border).toBe(false);
    expect(sample.params).toMatchObject([{ key: 'size', min: 20, max: 200, default: 84 }]);
  });

  it('cuts the plate around the artwork, with the inside filled', () => {
    // Artwork is 40 wide; a 1-unit margin each side makes the plate 42 wide, so 84 mm is a scale of 2.
    const outline = sample.outline({ size: 84 });
    expect(isSimple(outline)).toBe(true);
    const b = bounds(outline);
    expect(b.w).toBeCloseTo(84, 2);
    expect(b.h).toBeCloseTo(44, 1);
    expect(Math.abs(b.cx)).toBeLessThan(0.01);
    expect(Math.abs(b.cy)).toBeLessThan(0.01);
    expect(Math.abs(signedArea(outline))).toBeGreaterThan(84 * 44 * 0.97);
  });

  it('returns the artwork inside the plate, upright and scaled', () => {
    const outline = sample.outline({ size: 84 });
    const { regions, thinnest } = sample.artwork!({ size: 84 });
    expect(regions).toHaveLength(2);
    expect(thinnest).toBeCloseTo(2, 6);
    for (const region of regions) {
      for (const p of region.outer) expect(pointInPolygon(p, outline) || distanceToBoundary(p, outline) < 1e-3).toBe(true);
    }
    const [dot, frame] = [...regions].sort((a, b) => signedArea(a.outer) - signedArea(b.outer));
    expect(frame.holes).toHaveLength(1);
    // The dot is in the top-left of the drawing, so up and to the left once y points up.
    const d = bounds(dot.outer);
    expect(d.cx).toBeCloseTo((8 - 20) * 2, 1);
    expect(d.cy).toBeCloseTo((10 - 5) * 2, 1);
    expect(d.w).toBeCloseTo(8, 1);
  });

  it('puts text in the marked rectangle', () => {
    const outline = sample.outline({ size: 84 });
    const area = sample.textArea!({ params: { size: 84 }, inner: outline, innerBounds: bounds(outline), hole: null, holeAnchor: null });
    expect(area).toMatchObject({ w: 40, h: 12 });
    expect(area!.cx).toBeCloseTo((24 - 20) * 2, 6);
    expect(area!.cy).toBeCloseTo((10 - 13) * 2, 6);
  });

  it('uses a plate drawn in the file when there is one', () => {
    const withPlate = artworkShape({
      id: 'plated',
      name: 'Plated',
      svg: SAMPLE.replace('</svg>', '<circle id="plate" cx="20" cy="10" r="30"/></svg>'),
      size: { min: 20, max: 200, default: 60 },
      holeAnchors: [],
    });
    const b = bounds(withPlate.outline({ size: 60 }));
    expect(b.w).toBeCloseTo(60, 1);
    expect(b.h).toBeCloseTo(60, 1);
    expect(withPlate.artwork!({ size: 60 }).regions).toHaveLength(2);
  });

  it('says so when a file has no artwork', () => {
    expect(() => artworkShape({ id: 'x', name: 'X', svg: '<svg viewBox="0 0 1 1"></svg>', size: { min: 1, max: 2, default: 1 }, holeAnchors: [] }).outline({ size: 1 })).toThrow(/no artwork/i);
  });
});

describe('checkArtwork', () => {
  it('accepts a drawing a shape can be made from', () => {
    expect(checkArtwork(SAMPLE)).toEqual({ ok: true });
  });

  it('turns away a file over 200 KB', () => {
    const padded = SAMPLE.replace('</svg>', `<!--${'x'.repeat(200 * 1024)}--></svg>`);
    expect(checkArtwork(padded)).toMatchObject({ ok: false, problem: 'too-large', message: expect.stringMatching(/too large/) });
  });

  it('turns away a file with nothing to draw', () => {
    for (const svg of ['<svg viewBox="0 0 1 1"></svg>', '<svg viewBox="0 0 9 9"><rect id="text" width="5" height="2"/></svg>', 'not an svg', '']) {
      expect(checkArtwork(svg)).toMatchObject({ ok: false, problem: 'empty', message: expect.stringMatching(/no artwork/) });
    }
    expect(checkArtwork(undefined)).toMatchObject({ ok: false, problem: 'empty' });
  });

  it('turns away a drawing with more than 50,000 points, without working through it', () => {
    // 4,000 curves of 16 points each, in under 60 KB.
    const detailed = `<svg viewBox="0 0 10 10"><path d="M0 0${'c1 0 1 1 0 1'.repeat(4000)}z"/></svg>`;
    const started = performance.now();
    expect(checkArtwork(detailed)).toMatchObject({ ok: false, problem: 'too-detailed', message: expect.stringMatching(/too detailed/) });
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('cleanArtworkRecord', () => {
  it('fills in what is missing and keeps the width range in order', () => {
    expect(cleanArtworkRecord({ svg: SAMPLE })).toMatchObject({ name: 'Custom shape', size: { min: 30, max: 150, default: 80 }, holeAnchors: ['top'] });
    expect(cleanArtworkRecord({ svg: SAMPLE, size: { min: 500, max: 40, default: -3 }, holeAnchors: ['left', 'sideways'] })).toMatchObject({
      size: { min: 300, max: 300, default: 300 },
      holeAnchors: ['left'],
    });
    expect(cleanArtworkRecord({ id: 'abc' })).toBeNull();
    expect(cleanArtworkRecord(null)).toBeNull();
  });
});

describe('Christmas sweater', () => {
  const sweaterSpec = (patch: (s: LabelSpec) => void = () => {}): LabelSpec => {
    const spec = defaultSpec();
    spec.shape = { id: 'sweater', params: defaultParams('sweater') };
    spec.text.content = 'Juan';
    spec.text.size = 14;
    spec.hole = { enabled: true, diameter: 4, anchor: 'top', style: 'loop' };
    patch(spec);
    return sanitizeSpec(spec);
  };
  const font = loadFont('poppins');

  it('has room for a name and nothing to warn about at its default size', () => {
    const model = buildLabel(sweaterSpec(), font);
    expect(model.warnings).toEqual([]);
    expect(model.textSize).toBeGreaterThanOrEqual(6);
    expect(model.size.x).toBeCloseTo(100, 1);
  });

  it('keeps its whole pattern: many separate pieces, all inside the plate', () => {
    const spec = sweaterSpec();
    const { regions } = getShape('sweater').artwork!(spec.shape.params);
    expect(regions.length).toBeGreaterThanOrEqual(25);
    const plate = getShape('sweater').outline(spec.shape.params);
    for (const region of regions) expect(pointInPolygon(region.outer[0], plate)).toBe(true);
  });

  it('shows the pattern even with no name and no font', () => {
    for (const model of [buildLabel(sweaterSpec((s) => { s.text.content = ''; }), font), buildLabel(sweaterSpec(), null)]) {
      const text = model.bodies.find((b) => b.name === 'text');
      expect(text && text.triangles.length).toBeGreaterThan(1000);
      expect(model.warnings).toEqual([]);
    }
  });

  it('builds closed solids in every text mode, with and without the loop, on thick and thin plates', () => {
    for (const mode of ['raised', 'inlay', 'engraved'] as const) {
      for (const thickness of [0.6, 3]) {
        for (const style of ['loop', 'inside'] as const) {
          const model = buildLabel(sweaterSpec((s) => { s.text.mode = mode; s.thickness = thickness; s.hole.style = style; }), font);
          const label = `${mode}/${thickness}/${style}`;
          expect(model.warnings, label).toEqual([]);
          expect(model.bodies.length, label).toBe(mode === 'engraved' ? 1 : 2);
          for (const body of model.bodies) expect(countOpenEdges(body.triangles), label).toBe(0);
        }
      }
    }
  });

  it('moves the pattern with the plate when a loop is added', () => {
    const top = (model: ReturnType<typeof buildLabel>, name: string) => {
      const t = model.bodies.find((b) => b.name === name)!.triangles;
      let max = -Infinity;
      for (let i = 1; i < t.length; i += 3) max = Math.max(max, t[i]);
      return max;
    };
    const loop = buildLabel(sweaterSpec((s) => { s.text.content = ''; }), font);
    const none = buildLabel(sweaterSpec((s) => { s.text.content = ''; s.hole.enabled = false; }), font);
    // Without a loop the pattern's top edge is about a line's width under the plate's.
    const gap = top(none, 'plate') - top(none, 'text');
    expect(gap).toBeGreaterThan(0.2);
    expect(gap).toBeLessThan(2);
    // With one, the plate grows upward by the loop and the pattern shifts down with the sweater.
    expect(top(loop, 'plate') - top(loop, 'text')).toBeGreaterThan(gap + 3);
    expect(loop.size.y).toBeGreaterThan(none.size.y + 3);
  });

  it('still builds at its smallest size', () => {
    const model = buildLabel(sweaterSpec((s) => { s.shape.params.size = 60; }), font);
    expect(model.warnings).toEqual([]);
    for (const body of model.bodies) expect(countOpenEdges(body.triangles)).toBe(0);
  });

  it('says that lines under 0.4 mm might need a smaller nozzle', () => {
    // The sample's line is 2 mm at a width of 84, so 0.4 mm at 16.8.
    const id = registerArtwork({ id: 'fine', svg: SAMPLE, name: 'Fine', size: { min: 10, max: 200, default: 84 }, holeAnchors: ['top'] });
    const issuesAt = (size: number) => buildLabel(sanitizeSpec({ shape: { id, params: { size } }, text: { content: '' } }), font).issues;
    expect(issuesAt(17)).toEqual([]);
    expect(issuesAt(16)).toEqual([{ code: 'lines-too-thin' }]);
    expect(ISSUE_TEXT['lines-too-thin']).toMatch(/under 0\.4 mm .* smaller nozzle/);
    unregisterArtwork(id);
  });

  it('raises the pattern from the top of the plate, so no base layer takes its shape', () => {
    // A 3MF keeps the plate and the pattern as separate parts; where they overlap the
    // slicer prints the pattern, which showed as a partial pattern in the top base layer.
    const zs = (model: ReturnType<typeof buildLabel>, name: string) => {
      const t = model.bodies.find((b) => b.name === name)!.triangles;
      const found = new Set<number>();
      for (let i = 2; i < t.length; i += 3) found.add(Math.round(t[i] * 1000) / 1000);
      return [...found].sort((a, b) => a - b);
    };
    for (const [thickness, height] of [[1.6, 0.4], [5, 0.4]]) {
      const model = buildLabel(sweaterSpec((s) => { s.text.mode = 'raised'; s.thickness = thickness; s.text.height = height; }), font);
      expect(zs(model, 'plate')).toEqual([0, thickness]);
      expect(zs(model, 'text')).toEqual([thickness, thickness + height]);
    }
  });

  it('fits long names by shrinking them', () => {
    const model = buildLabel(sweaterSpec((s) => { s.text.content = 'Maximiliano'; }), font);
    expect(model.textShrunk).toBe(true);
    expect(model.textSize).toBeGreaterThan(3);
  });
});

describe('artwork fill rules', () => {
  it('honours fill-rule="evenodd" for shapes with cut-outs drawn in the same direction', () => {
    const frame = artworkShape({
      id: 'frame',
      name: 'Frame',
      svg: '<svg viewBox="0 0 20 20"><path fill-rule="evenodd" d="M0 0H20V20H0Z M5 5H15V15H5Z"/></svg>',
      size: { min: 1, max: 100, default: 22 },
      holeAnchors: [],
    });
    const { regions } = frame.artwork!({ size: 22 });
    expect(regions).toHaveLength(1);
    expect(regions[0].holes).toHaveLength(1);
  });
});

describe('artworkTextSlot', () => {
  const frame = (slot: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20">
  <rect x="0.5" y="0.5" width="39" height="19" fill="none" stroke="#000" stroke-width="1"/>${slot}
</svg>`;

  it('finds a name area that lies on the plate', () => {
    expect(artworkTextSlot(SAMPLE)).toBe('inside');
  });

  it('notices a name area that hangs over the edge', () => {
    expect(artworkTextSlot(frame('<rect id="text" x="30" y="10" width="20" height="6"/>'))).toBe('outside');
  });

  it('notices a name area that is off the plate altogether', () => {
    expect(artworkTextSlot(frame('<rect id="text" x="60" y="40" width="20" height="6"/>'))).toBe('outside');
  });

  it('reports a drawing with no name area, or one that cannot be read', () => {
    expect(artworkTextSlot(frame(''))).toBe('none');
    expect(artworkTextSlot('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>')).toBe('none');
  });
});
