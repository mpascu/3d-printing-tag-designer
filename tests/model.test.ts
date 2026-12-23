import { describe, expect, it } from 'vitest';
import { modelToStl, toAsciiStl, toBinaryStl } from '../src/export/stl';
import { bounds, distanceToBoundary, isSimple, pointInPolygon, signedArea } from '../src/geometry/polygon';
import { qrMatrix } from '../src/geometry/qr';
import { countOpenEdges } from '../src/geometry/solid';
import { batchScale, buildLabel, frameOf, ISSUE_TEXT, placeText } from '../src/model/build';
import { defaultSpec, sanitizeSpec, type LabelSpec, type TextMode } from '../src/model/spec';
import { defaultParams, getShape, listShapes, registerArtwork, unregisterArtwork } from '../src/shapes/registry';
import { loadFont } from './helpers';

const font = loadFont('poppins');

const specFor = (shapeId: string, patch: (s: LabelSpec) => void = () => {}): LabelSpec => {
  const spec = defaultSpec();
  spec.shape = { id: shapeId, params: defaultParams(shapeId) };
  patch(spec);
  return sanitizeSpec(spec);
};

const zRange = (tris: Float32Array) => {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 2; i < tris.length; i += 3) {
    min = Math.min(min, tris[i]);
    max = Math.max(max, tris[i]);
  }
  return { min, max };
};

/** The back as the "3dtag.app on back" switch used to make it. */
const bothOnBack = (s: LabelSpec) => {
  s.back.text.enabled = true;
  s.back.qr.enabled = true;
};

describe('sanitizeSpec', () => {
  it('returns defaults for junk', () => {
    expect(sanitizeSpec(null)).toEqual(defaultSpec());
    expect(sanitizeSpec('nope')).toEqual(defaultSpec());
  });
  it('reads the back, and turns the switch from older designs into the text and QR code it stood for', () => {
    const on = defaultSpec();
    bothOnBack(on);
    expect(sanitizeSpec({ backWatermark: true }).back).toEqual(on.back);
    expect(sanitizeSpec({ backWatermark: false }).back).toEqual(defaultSpec().back);
    expect(sanitizeSpec({ backWatermark: true, back: {} }).back).toEqual(defaultSpec().back);
    expect(sanitizeSpec(on)).toEqual(on);
    const odd = sanitizeSpec({ back: { text: { enabled: 1, content: 'x'.repeat(500), font: 'nope', size: 900 }, qr: { enabled: true, content: 7, size: 1 }, mode: 'raised', depth: 50 } }, ['poppins']).back;
    expect(odd.text).toMatchObject({ enabled: false, font: 'poppins', size: 40 });
    expect(odd.text.content).toHaveLength(200);
    expect(odd.qr).toEqual({ enabled: true, content: 'https://3dtag.app', size: 15 });
    expect(odd).toMatchObject({ mode: 'inlay', depth: 3 });
  });
  it('clamps numbers and rejects unknown shapes, fonts and modes', () => {
    const spec = sanitizeSpec(
      { shape: { id: 'blob', params: { width: 9999 } }, thickness: -5, text: { font: 'comic', mode: 'hologram', size: '12' } },
      ['poppins'],
    );
    expect(spec.shape.id).toBe('rectangle');
    expect(spec.shape.params.width).toBe(200);
    expect(spec.thickness).toBe(0.4);
    expect(spec.text.font).toBe('poppins');
    expect(spec.text.mode).toBe('raised');
    expect(spec.text.size).toBe(12);
  });
  it('remembers the hole choice on shapes that cannot take one, and the model ignores it', () => {
    const spec = sanitizeSpec({ shape: { id: 'stake' }, hole: { enabled: true } });
    expect(spec.hole.enabled).toBe(true);
    expect(frameOf(spec).hole).toBeNull();
    expect(frameOf(spec).warnings).toEqual([]);
  });
  it('round-trips a valid spec unchanged', () => {
    const spec = specFor('star', (s) => { s.hole.enabled = true; s.text.mode = 'engraved'; });
    expect(sanitizeSpec(JSON.parse(JSON.stringify(spec)))).toEqual(spec);
  });
});

describe('frame', () => {
  it('puts the hole on the requested side and moves text away from it', () => {
    const right = frameOf(specFor('rectangle', (s) => { s.hole.enabled = true; s.hole.anchor = 'right'; }));
    expect(right.hole!.x).toBeGreaterThan(20);
    expect(right.area!.cx).toBeLessThan(0);
    const left = frameOf(specFor('rectangle', (s) => { s.hole.enabled = true; s.hole.anchor = 'left'; }));
    expect(left.hole!.x).toBeLessThan(-20);
    expect(left.area!.cx).toBeGreaterThan(0);
  });
  it('shrinks the text area by the border', () => {
    const plain = frameOf(specFor('rectangle'));
    const bordered = frameOf(specFor('rectangle', (s) => { s.border.enabled = true; s.border.width = 2; }));
    expect(bordered.area!.w).toBeCloseTo(plain.area!.w - 4, 5);
    expect(bordered.area!.h).toBeCloseTo(plain.area!.h - 4, 5);
  });
  it('warns instead of failing when a hole cannot fit', () => {
    const spec = specFor('rectangle', (s) => { s.shape.params.height = 8; s.hole.enabled = true; s.hole.diameter = 8; });
    const frame = frameOf(spec);
    expect(frame.hole).toBeNull();
    expect(frame.warnings).toHaveLength(1);
  });
});

describe('every shape', () => {
  for (const shape of listShapes()) {
    it(`${shape.name}: text, hole and border all stay inside the outline`, () => {
      const spec = specFor(shape.id, (s) => { s.hole.enabled = true; s.border.enabled = true; s.text.content = 'Basil | 2026'; });
      const frame = frameOf(spec, font);
      const b = bounds(frame.outline);
      if (shape.holeAnchors.length) {
        expect(frame.hole, 'hole placed').not.toBeNull();
        expect(pointInPolygon(frame.hole!, frame.inner)).toBe(true);
        expect(distanceToBoundary(frame.hole!, frame.inner)).toBeGreaterThanOrEqual(frame.hole!.r + 1.9);
      }
      if (!shape.wrap) expect(frame.area, 'text area found').not.toBeNull();
      const placed = placeText(spec, frame, font, spec.text.content)!;
      expect(placed, 'text placed').not.toBeNull();
      for (const letter of placed.letters) {
        for (const p of letter.outer) {
          expect(pointInPolygon(p, frame.inner), `glyph point inside ${shape.id}`).toBe(true);
          if (frame.hole) expect(Math.hypot(p.x - frame.hole.x, p.y - frame.hole.y)).toBeGreaterThan(frame.hole.r);
        }
      }
      expect(b.w).toBeGreaterThan(0);
    });

    if (shape.holeAnchors.length > 1) {
      it(`${shape.name}: every supported hole position places a valid hole and leaves room for text`, () => {
        for (const anchor of shape.holeAnchors) {
          const spec = specFor(shape.id, (s) => {
            s.hole.enabled = true;
            s.hole.anchor = anchor;
            s.text.content = 'Sage';
          });
          const frame = frameOf(spec, font);
          expect(frame.hole, `${shape.id} @ ${anchor}: hole placed`).not.toBeNull();
          expect(pointInPolygon(frame.hole!, frame.inner), `${shape.id} @ ${anchor}: inside inner`).toBe(true);
          expect(distanceToBoundary(frame.hole!, frame.inner), `${shape.id} @ ${anchor}: margin`).toBeGreaterThanOrEqual(frame.hole!.r + 1.9);
          const placed = placeText(spec, frame, font, spec.text.content);
          expect(placed, `${shape.id} @ ${anchor}: text placed`).not.toBeNull();
          const model = buildLabel(spec, font);
          expect(model.warnings, `${shape.id} @ ${anchor}: warnings`).toEqual([]);
          for (const body of model.bodies) {
            expect(countOpenEdges(body.triangles), `${shape.id} @ ${anchor}: ${body.name} open edges`).toBe(0);
          }
        }
      });
    }

    for (const mode of ['raised', 'inlay', 'engraved'] as TextMode[]) {
      it(`${shape.name}: ${mode} model is a closed solid`, () => {
        const spec = specFor(shape.id, (s) => { s.text.mode = mode; s.hole.enabled = true; s.border.enabled = true; s.text.content = 'Mint & Sage | 8'; });
        const model = buildLabel(spec, font);
        expect(model.warnings).toEqual([]);
        expect(model.bodies.map((b) => b.name)).toEqual(mode === 'engraved' ? ['plate'] : ['plate', 'text']);
        for (const body of model.bodies) {
          expect(body.triangles.length % 9).toBe(0);
          expect(body.triangles.every(Number.isFinite)).toBe(true);
          expect(countOpenEdges(body.triangles), `${body.name} open edges`).toBe(0);
        }
        expect(zRange(model.bodies[0].triangles).min).toBe(0);
      });
    }
  }
});

describe('a custom shape', () => {
  // A frame, a dot and a marked name area, as a design file would bring them.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20">
  <rect x="0.5" y="0.5" width="39" height="19" fill="none" stroke="#000" stroke-width="1"/>
  <circle cx="8" cy="5" r="2"/>
  <rect id="text" x="14" y="10" width="20" height="6"/>
</svg>`;

  for (const mode of ['raised', 'inlay', 'engraved'] as TextMode[]) {
    for (const style of ['inside', 'loop'] as const) {
      it(`${mode} model with a hole ${style === 'loop' ? 'in a loop' : 'inside'} is a closed solid`, () => {
        const id = registerArtwork({ id: 'model-test', svg, name: 'Sample', size: { min: 20, max: 200, default: 84 }, holeAnchors: ['top'] });
        try {
          const spec = specFor(id, (s) => { s.text.mode = mode; s.text.content = 'Mint'; s.hole.enabled = true; s.hole.style = style; });
          expect(spec.shape).toEqual({ id: 'art:model-test', params: { size: 84 } });
          const model = buildLabel(spec, font);
          expect(model.warnings).toEqual([]);
          expect(model.textSize).not.toBeNull();
          expect(model.bodies.map((b) => b.name)).toEqual(mode === 'engraved' ? ['plate'] : ['plate', 'text']);
          for (const body of model.bodies) {
            expect(body.triangles.length % 9).toBe(0);
            expect(body.triangles.every(Number.isFinite)).toBe(true);
            expect(countOpenEdges(body.triangles), `${body.name} open edges`).toBe(0);
          }
          expect(zRange(model.bodies[0].triangles).min).toBe(0);
          expect(model.size.x).toBeCloseTo(84, 1);
        } finally {
          unregisterArtwork(id);
        }
      });
    }
  }
});

describe('buildLabel', () => {
  it('raises text above the plate by the text height', () => {
    const model = buildLabel(specFor('rectangle'), font);
    expect(zRange(model.bodies[1].triangles).max).toBeCloseTo(3 + 1.2);
    expect(model.size).toEqual({ x: 60, y: 20, z: expect.closeTo(4.2) });
  });
  it('keeps engraved and inlaid text flush with the top and leaves a floor', () => {
    const engraved = buildLabel(specFor('rectangle', (s) => { s.text.mode = 'engraved'; s.text.height = 5; }), font);
    expect(zRange(engraved.bodies[0].triangles).max).toBeCloseTo(3);
    expect(engraved.overlay).not.toBeNull();
    const inlay = buildLabel(specFor('rectangle', (s) => { s.text.mode = 'inlay'; s.text.height = 5; }), font);
    const z = zRange(inlay.bodies[1].triangles);
    expect(z.max).toBeCloseTo(3);
    expect(z.min).toBeCloseTo(0.4);
    expect(inlay.separateText).toBe(true);
  });
  it('builds just the plate with no font or no text', () => {
    expect(buildLabel(specFor('circle'), null).bodies).toHaveLength(1);
    expect(buildLabel(specFor('circle', (s) => { s.text.content = '  '; }), font).bodies).toHaveLength(1);
  });
  it('reports when text had to shrink', () => {
    const model = buildLabel(specFor('rectangle', (s) => { s.text.content = 'A very long label that cannot fit'; }), font);
    expect(model.textShrunk).toBe(true);
    expect(model.textSize!).toBeLessThan(10);
  });
  it('mirrors the model when asked', () => {
    const spec = specFor('rectangle', (s) => { s.text.content = 'L'; s.text.align = 'left'; });
    const normal = buildLabel(spec, font).bodies[1].triangles;
    const mirrored = buildLabel({ ...spec, mirror: true }, font).bodies[1].triangles;
    const meanX = (t: Float32Array) => t.filter((_, i) => i % 3 === 0).reduce((a, b) => a + b, 0) / (t.length / 3);
    expect(meanX(normal)).toBeLessThan(0);
    expect(meanX(mirrored)).toBeCloseTo(-meanX(normal), 3);
    expect(countOpenEdges(mirrored)).toBe(0);
  });
  it('puts the raised border in the text body when matchTextColour is enabled', () => {
    for (const mode of ['raised', 'inlay', 'engraved'] as TextMode[]) {
      const samePlate = buildLabel(specFor('rectangle', (s) => { s.text.mode = mode; s.border.enabled = true; s.border.matchTextColour = false; }), font);
      const matchText = buildLabel(specFor('rectangle', (s) => { s.text.mode = mode; s.border.enabled = true; s.border.matchTextColour = true; }), font);
      expect(matchText.warnings).toEqual([]);
      expect(matchText.bodies.map((b) => b.name)).toEqual(['plate', 'text']);
      expect(matchText.bodies[0].triangles.length).toBeLessThan(samePlate.bodies[0].triangles.length);
      const baseTextTris = samePlate.bodies.find((b) => b.name === 'text')?.triangles.length ?? 0;
      expect(matchText.bodies[1].triangles.length).toBeGreaterThan(baseTextTris);
      for (const body of matchText.bodies) {
        expect(countOpenEdges(body.triangles), `${mode} ${body.name}`).toBe(0);
      }
    }
  });
  it('inlays a QR code over 3dtag.app flat into the back of the plate as closed solids', () => {
    const tall = (patch: (s: LabelSpec) => void = () => {}) =>
      specFor('rectangle', (s) => { s.shape.params.height = 30; bothOnBack(s); patch(s); });
    for (const mode of ['raised', 'inlay', 'engraved'] as TextMode[]) {
      const model = buildLabel(tall((s) => { s.text.mode = mode; }), font);
      expect(model.warnings).toEqual([]);
      expect(model.bodies.map((b) => b.name)).toEqual(['plate', 'text']);
      expect(model.separateText).toBe(true);
      expect(zRange(model.bodies[1].triangles).min).toBeCloseTo(0);
      for (const body of model.bodies) {
        expect(countOpenEdges(body.triangles), `${mode} ${body.name}`).toBe(0);
      }
    }
    const noFrontText = buildLabel(tall((s) => { s.text.content = ''; s.text.font = 'roboto'; }), loadFont('roboto'), { backFont: font });
    expect(noFrontText.bodies.map((b) => b.name)).toEqual(['plate', 'text']);
    expect(zRange(noFrontText.bodies[1].triangles)).toEqual({ min: 0, max: expect.closeTo(0.4) });
    for (const body of noFrontText.bodies) expect(countOpenEdges(body.triangles)).toBe(0);
    // Back inlay: QR code on top, text under it, both inside the plate with room to spare.
    const back = noFrontText.bodies[1].triangles;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < back.length; i += 3) {
      minX = Math.min(minX, back[i]); maxX = Math.max(maxX, back[i]);
      minY = Math.min(minY, back[i + 1]); maxY = Math.max(maxY, back[i + 1]);
    }
    expect(minY).toBeGreaterThanOrEqual(-14);
    expect(maxY).toBeLessThanOrEqual(14 - 2 * 0.8);
    expect(maxY - minY).toBeGreaterThan(21 * 0.8);
    expect(minX + maxX).toBeCloseTo(0, 1);
  });
  it('leaves the QR code off a tag that is too small for it, and says so', () => {
    const model = buildLabel(specFor('rectangle', (s) => { bothOnBack(s); }), font);
    expect(model.warnings).toEqual([ISSUE_TEXT['qr-too-small']]);
    expect(model.issues).toEqual([{ code: 'qr-too-small' }]);
    expect(model.bodies.map((b) => b.name)).toEqual(['plate', 'text']);
    for (const body of model.bodies) expect(countOpenEdges(body.triangles)).toBe(0);

    const tooThin = buildLabel(specFor('rectangle', (s) => { s.thickness = 0.4; bothOnBack(s); }), font);
    expect(tooThin.warnings).toHaveLength(1);
    expect(tooThin.warnings[0]).toMatch(/too thin/);
    expect(tooThin.issues).toEqual([{ code: 'plate-too-thin' }]);
    expect(tooThin.bodies).toHaveLength(2);
  });
  describe('the back', () => {
    /** A plain front, so that everything in the text body is on the back. */
    const backOf = (patch: (back: LabelSpec['back']) => void, more: (s: LabelSpec) => void = () => {}) =>
      specFor('rectangle', (s) => { s.shape.params.width = 80; s.shape.params.height = 60; s.text.content = ''; more(s); patch(s.back); });
    const spread = (tris: Float32Array) => {
      const xs = tris.filter((_, i) => i % 3 === 0), ys = tris.filter((_, i) => i % 3 === 1);
      const range = (v: Float32Array) => v.reduce(([lo, hi], n) => [Math.min(lo, n), Math.max(hi, n)], [Infinity, -Infinity]);
      return { x: range(xs), y: range(ys) };
    };

    it('is plain unless something is switched on and filled in', () => {
      for (const patch of [() => {}, (b: LabelSpec['back']) => { b.text = { ...b.text, enabled: true, content: ' ' }; b.qr = { ...b.qr, enabled: true, content: '  ' }; }]) {
        const model = buildLabel(backOf(patch), font);
        expect(model.bodies.map((b) => b.name)).toEqual(['plate']);
        expect(model.back).toEqual({ textSize: null, textShrunk: false, qrSize: null, missingGlyphs: [] });
        expect(model.issues).toEqual([]);
      }
    });
    it('takes the QR code or the text alone', () => {
      const qr = buildLabel(backOf((b) => { b.qr.enabled = true; }), null);
      expect(qr.back).toMatchObject({ textSize: null, qrSize: expect.closeTo(30) });
      const text = buildLabel(backOf((b) => { b.text.enabled = true; }), font);
      expect(text.back).toMatchObject({ textSize: 6, textShrunk: false, qrSize: null });
      for (const model of [qr, text]) {
        expect(model.issues).toEqual([]);
        for (const body of model.bodies) expect(countOpenEdges(body.triangles)).toBe(0);
      }
    });
    it('makes the QR code the size asked for, as far as it fits and can be scanned', () => {
      const sizeFor = (size: number) => buildLabel(backOf((b) => { b.qr = { ...b.qr, enabled: true, size }; }), font).back.qrSize!;
      expect(sizeFor(40)).toBeCloseTo(40);
      expect(sizeFor(15)).toBeCloseTo(21 * 0.8);
      expect(sizeFor(100)).toBeLessThan(58);
      expect(sizeFor(100)).toBeGreaterThan(45);
    });
    it('sets the text as asked: size, lines, side and height', () => {
      const lettersOf = (patch: (b: LabelSpec['back']) => void) => spread(buildLabel(backOf((b) => { b.text.enabled = true; b.text.content = 'Ab'; patch(b); }), font).bodies[1].triangles);
      const plain = lettersOf(() => {});
      expect((lettersOf((b) => { b.text.size = 12; }).x[1]) / plain.x[1]).toBeCloseTo(2, 1);
      const two = lettersOf((b) => { b.text.content = 'Ab // Ab'; });
      expect(two.y[1] - two.y[0]).toBeGreaterThan(2 * (plain.y[1] - plain.y[0]));
      // Seen from the front the back is mirrored: its left is on the right.
      expect(lettersOf((b) => { b.text.align = 'left'; }).x[1]).toBeCloseTo(40 - 2, 0);
      expect(lettersOf((b) => { b.offsetY = 5; }).y[1] - plain.y[1]).toBeCloseTo(5);
      expect(buildLabel(backOf((b) => { b.text = { ...b.text, enabled: true, content: 'Чай' }; }), font).back.missingGlyphs).toEqual(['Ч', 'а', 'й']);
    });
    it('goes as deep as asked, but leaves a floor', () => {
      const depthFor = (depth: number, thickness: number) => zRange(buildLabel(backOf((b) => { b.qr.enabled = true; b.depth = depth; }, (s) => { s.thickness = thickness; }), font).bodies[1].triangles).max;
      expect(depthFor(1.5, 3)).toBeCloseTo(1.5);
      expect(depthFor(3, 2)).toBeCloseTo(1.6);
    });
    it('can be cut into the plate, which leaves a single part', () => {
      const model = buildLabel(backOf((b) => { b.qr.enabled = true; b.text.enabled = true; b.mode = 'engraved'; }), font);
      expect(model.bodies.map((b) => b.name)).toEqual(['plate']);
      expect(model.separateText).toBe(false);
      expect(countOpenEdges(model.bodies[0].triangles)).toBe(0);
      expect(zRange(model.overlay!).max).toBeCloseTo(0.38);
    });
    it('keeps the text when there is no room for the QR code, and the other way round', () => {
      const long = buildLabel(backOf((b) => { b.qr = { ...b.qr, enabled: true, content: 'x'.repeat(300) }; b.text.enabled = true; }), font);
      expect(long.back).toMatchObject({ textSize: 6, qrSize: null });
      expect(long.issues).toEqual([{ code: 'qr-too-small' }]);
      const narrow = buildLabel(backOf((b) => { b.qr.enabled = true; b.text = { ...b.text, enabled: true, padding: 20 }; }, (s) => { s.shape.params.width = 40; }), font);
      expect(narrow.back).toMatchObject({ textSize: null, qrSize: expect.closeTo(30) });
      expect(narrow.issues).toEqual([{ code: 'back-text-no-room' }]);
    });
    it('waits for its font, unless the front uses the same one', () => {
      const spec = backOf((b) => { b.qr.enabled = true; b.text.enabled = true; b.text.font = 'roboto'; });
      expect(buildLabel(spec, font).bodies).toHaveLength(1);
      expect(buildLabel(spec, font, { backFont: loadFont('roboto') }).bodies).toHaveLength(2);
    });
    it('shows the QR code the right way round to someone who turns the tag over', () => {
      const content = 'https://example.com/Path?q=1';
      const model = buildLabel(backOf((b) => { b.qr = { ...b.qr, enabled: true, content }; }), font);
      const matrix = qrMatrix(content)!;
      const { x, y } = spread(model.bodies[1].triangles);
      const n = matrix.length, m = (x[1] - x[0]) / n;
      const tris = model.bodies[1].triangles;
      const dark = (px: number, py: number) => {
        for (let i = 0; i < tris.length; i += 9) {
          if (tris[i + 2] > 1e-6 || tris[i + 5] > 1e-6 || tris[i + 8] > 1e-6) continue;
          const corner = (k: number) => ({ x: tris[i + 3 * k], y: tris[i + 3 * k + 1] });
          if (pointInPolygon({ x: px, y: py }, [corner(0), corner(1), corner(2)])) return true;
        }
        return false;
      };
      // Columns run from the right here, because this looks through the tag from the front.
      const seen = matrix.map((row, r) => row.map((_, c) => dark(x[1] - (c + 0.45) * m, y[1] - (r + 0.45) * m)));
      expect(seen).toEqual(matrix);
    });
  });
  it('lists an issue code for every warning, in the same order', () => {
    let warned = 0;
    for (const def of listShapes()) {
      for (const style of ['inside', 'loop'] as const) {
        // Settings chosen to be refused: a border and a hole far too big for the shape.
        const spec = specFor(def.id, (s) => {
          s.border = { ...s.border, enabled: true, width: 6 };
          s.hole = { ...s.hole, enabled: true, style, diameter: 12 };
          s.thickness = 0.4;
          bothOnBack(s);
        });
        for (const built of [frameOf(spec, font), buildLabel(spec, font), buildLabel(spec, font, { text: '' })]) {
          expect(built.issues.map((issue) => ISSUE_TEXT[issue.code]), `${def.id} ${style}`).toEqual(built.warnings);
          warned += built.warnings.length;
        }
      }
    }
    expect(warned).toBeGreaterThan(10);
    expect(frameOf(specFor('contour', (s) => { s.text.content = '   '; }), font).issues).toEqual([{ code: 'text-needed' }]);
  });
  it('builds closed solids from Russian and Ukrainian in every font that has Cyrillic', { timeout: 180_000 }, async () => {
    const { FONTS } = await import('../src/fonts/catalog');
    const texts = ['АБВГДЕЁЖЗИЙКЛМ // НОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклм // нопрстуфхцчшщъыьэюя', 'ҐЄІЇґєії № 7 // Привіт, світе!'];
    const cyrillic = FONTS.filter((f) => f.cyrillic);
    expect(cyrillic.length).toBeGreaterThanOrEqual(10);
    for (const f of cyrillic) {
      for (const mode of ['raised', 'inlay', 'engraved'] as TextMode[]) {
        for (const content of texts) {
          const model = buildLabel(specFor('rectangle', (s) => { s.shape.params.width = 200; s.shape.params.height = 60; s.text.mode = mode; s.text.content = content; }), loadFont(f.id));
          expect(model.warnings, `${f.id} ${mode} ${content}`).toEqual([]);
          expect(model.missingGlyphs, `${f.id} ${content}`).toEqual([]);
          expect(model.bodies.length, `${f.id} ${mode} ${content}`).toBeGreaterThanOrEqual(mode === 'engraved' ? 1 : 2);
          for (const body of model.bodies) expect(countOpenEdges(body.triangles), `${f.id} ${mode} ${content}`).toBe(0);
        }
      }
    }
  });
  it('says which characters the font could not draw, without making it a warning', () => {
    const cyrillic = buildLabel(specFor('rectangle', (s) => { s.text.content = 'Соль | Salt // Перец'; }), font);
    expect(cyrillic.missingGlyphs).toEqual(['С', 'о', 'л', 'ь', 'П', 'е', 'р', 'ц']);
    expect(cyrillic.warnings).toEqual([]);
    expect(buildLabel(specFor('rectangle'), font).missingGlyphs).toEqual([]);
    // The text given to a batch entry is what counts, not the design's own.
    expect(buildLabel(specFor('rectangle'), font, { text: 'Чай' }).missingGlyphs).toEqual(['Ч', 'а', 'й']);
    expect(buildLabel(specFor('rectangle', (s) => { s.text.content = 'Чай'; }), null).missingGlyphs).toEqual([]);
  });
  it('keeps the back inlay clear of a hole and inside every kind of shape', () => {
    for (const anchor of ['left', 'right'] as const) {
      const spec = specFor('rectangle', (s) => {
        s.shape.params.height = 30; s.text.content = ''; bothOnBack(s);
        s.hole.enabled = true; s.hole.anchor = anchor;
      });
      const model = buildLabel(spec, font);
      expect(model.warnings).toEqual([]);
      const hole = frameOf(spec).hole!;
      const back = model.bodies[1].triangles;
      for (let i = 0; i < back.length; i += 3) {
        expect(Math.hypot(back[i] - hole.x, back[i + 1] - hole.y)).toBeGreaterThan(hole.r + 0.9);
      }
      for (const body of model.bodies) expect(countOpenEdges(body.triangles)).toBe(0);
    }
    for (const def of listShapes()) {
      const spec = specFor(def.id, (s) => { bothOnBack(s); s.text.mode = 'inlay'; });
      const model = buildLabel(spec, font);
      const outline = frameOf(spec, font).outline;
      for (const body of model.bodies) expect(countOpenEdges(body.triangles), `${def.id} ${body.name}`).toBe(0);
      // Text-only front, so anything at z = 0 in the text body is the back inlay.
      const text = model.bodies.find((b) => b.name === 'text')?.triangles ?? new Float32Array();
      for (let i = 0; i < text.length; i += 3) {
        if (text[i + 2] > 1e-6 || spec.mirror) continue;
        expect(pointInPolygon({ x: text[i], y: text[i + 1] }, outline), def.id).toBe(true);
      }
    }
  });
  it('stays closed when a font stores a straight stroke as a run of points', () => {
    // Dancing Script does this in "/"; the run yields a zero-area triangle in
    // the top face, which once came out facing the wrong way and left a gap.
    const spec = specFor('rectangle', (s) => { s.shape.params.width = 200; s.shape.params.height = 60; s.text.mode = 'engraved'; s.text.content = '0123456789 // @&#%!?.,:;-+*/()'; });
    expect(countOpenEdges(buildLabel(spec, loadFont('dancing-script')).bodies[0].triangles)).toBe(0);
  });
  it('works with every bundled font', async () => {
    const { FONTS } = await import('../src/fonts/catalog');
    for (const f of FONTS) {
      for (const mode of ['raised', 'engraved'] as TextMode[]) {
        for (const content of ['ABCDEFGHIJKLM // NOPQRSTUVWXYZ', 'abcdefghijklm // nopqrstuvwxyz', '0123456789 // @&#%!?.,:;-+*/()', 'ÆØÅæøå // ÄÖÜäöüéèñç €$£°']) {
          const model = buildLabel(specFor('rectangle', (s) => { s.shape.params.width = 200; s.shape.params.height = 60; s.text.mode = mode; s.text.content = content; }), loadFont(f.id));
          expect(model.warnings, `${f.id} ${content}`).toEqual([]);
          for (const body of model.bodies) expect(countOpenEdges(body.triangles), `${f.id} ${mode} ${content}`).toBe(0);
        }
      }
    }
  }, 120_000);
});

describe('batchScale', () => {
  it('finds the entry that needs the smallest text', () => {
    const spec = specFor('rectangle');
    const { scale, tightest } = batchScale(spec, font, ['Salt', 'Smoked paprika flakes', 'Dill']);
    expect(tightest).toBe('Smoked paprika flakes');
    expect(scale).toBeLessThan(1);
    const salt = buildLabel(spec, font, { text: 'Salt', maxTextScale: scale });
    expect(salt.textSize).toBeCloseTo(10 * scale);
  });
});

describe('STL export', () => {
  const model = buildLabel(specFor('rectangle'), font);
  it('writes binary STL with the right size and triangle count', () => {
    const data = toBinaryStl(model.bodies, 'solid test');
    const count = model.bodies.reduce((n, b) => n + b.triangles.length / 9, 0);
    expect(data.byteLength).toBe(84 + count * 50);
    expect(new DataView(data.buffer).getUint32(80, true)).toBe(count);
    expect(new TextDecoder().decode(data.slice(0, 5))).not.toBe('solid');
  });
  it('writes text STL with one named solid per body', () => {
    const text = toAsciiStl(model.bodies);
    expect(text.match(/^solid \w+$/gm)).toEqual(['solid plate', 'solid text']);
    expect(text.match(/facet normal/g)!.length).toBe(model.bodies.reduce((n, b) => n + b.triangles.length / 9, 0));
    expect(text).not.toMatch(/NaN|-0 /);
  });
  it('uses text STL only for inlaid text', () => {
    expect(modelToStl(model).format).toBe('binary');
    const inlay = buildLabel(specFor('rectangle', (s) => { s.text.mode = 'inlay'; }), font);
    expect(modelToStl(inlay).format).toBe('text');
  });
});

describe('outside hanging loop', () => {
  const looped = (shapeId: string, patch: (s: LabelSpec) => void = () => {}) =>
    specFor(shapeId, (s) => {
      s.hole.enabled = true;
      s.hole.style = 'loop';
      patch(s);
    });

  it('defaults a missing or unknown hole style to inside', () => {
    const old = defaultSpec() as unknown as { hole: Record<string, unknown> };
    delete old.hole.style;
    expect(sanitizeSpec(old).hole.style).toBe('inside');
    expect(sanitizeSpec({ hole: { style: 'sideways' } }).hole.style).toBe('inside');
    expect(sanitizeSpec({ hole: { style: 'loop' } }).hole.style).toBe('loop');
  });

  it('makes the tag taller and leaves the whole face for text', () => {
    const plain = specFor('rectangle');
    const inside = specFor('rectangle', (s) => { s.hole.enabled = true; s.hole.anchor = 'top'; });
    const loop = looped('rectangle', (s) => { s.hole.anchor = 'top'; });
    const plainSize = buildLabel(plain, font).size;
    expect(buildLabel(inside, font).size.y).toBeCloseTo(plainSize.y, 6);
    const model = buildLabel(loop, font);
    expect(model.size.y).toBeGreaterThan(plainSize.y + loop.hole.diameter);
    expect(model.size.x).toBeCloseTo(plainSize.x, 6);
    expect(model.warnings).toEqual([]);
    // No room is taken from the text, unlike a hole inside the plate.
    expect(frameOf(loop).area!.h).toBeCloseTo(frameOf(plain).area!.h, 6);
    expect(frameOf(loop).area!.h).toBeGreaterThan(frameOf(inside).area!.h);
  });

  it('gives a simple, centred outline with a rimmed hole for every shape and anchor', () => {
    for (const shape of listShapes().filter((s) => !s.wrap)) {
      for (const anchor of shape.holeAnchors) {
        const spec = looped(shape.id, (s) => { s.hole.anchor = anchor; });
        const frame = frameOf(spec);
        const label = `${shape.id}/${anchor}`;
        expect(frame.warnings, label).toEqual([]);
        expect(frame.hole, label).not.toBeNull();
        expect(isSimple(frame.outline), label).toBe(true);
        const b = bounds(frame.outline);
        expect(Math.abs(b.cx), label).toBeLessThan(0.01);
        expect(Math.abs(b.cy), label).toBeLessThan(0.01);
        expect(pointInPolygon(frame.hole!, frame.outline), label).toBe(true);
        expect(distanceToBoundary(frame.hole!, frame.outline), label).toBeGreaterThanOrEqual(frame.hole!.r + 1);
        // The hole sits outside the plain shape, not in it.
        const plain = frameOf(specFor(shape.id)).outline;
        expect(signedArea(frame.outline), label).toBeGreaterThan(signedArea(plain) + 5);
      }
    }
  });

  it('builds closed solids with a loop, a border and text', () => {
    for (const id of ['rectangle', 'star', 'heart', 'crescent']) {
      const spec = looped(id, (s) => { s.border.enabled = true; s.hole.anchor = getShape(id).holeAnchors[0]; });
      const model = buildLabel(spec, font);
      for (const body of model.bodies) expect(countOpenEdges(body.triangles), id).toBe(0);
    }
  });
});
