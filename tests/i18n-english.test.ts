import { beforeAll, describe, expect, it } from 'vitest';
import { brand } from '../src/brand';
import { FONT_STYLES } from '../src/fonts/catalog';
import i18n, { startLanguage } from '../src/i18n';
import en from '../src/i18n/locales/en.json';
import { artworkProblemText, documentProblemText, fontGroupLabel, issueText, paramLabel, shapeHint, shapeName, unitLabel } from '../src/i18n/text';
import { ISSUE_TEXT, type IssueCode } from '../src/model/build';
import { DOCUMENT_FORMAT, parseDocument } from '../src/model/document';
import { defaultSpec } from '../src/model/spec';
import { artworkShape, checkArtwork, NO_PLATE } from '../src/shapes/artwork';
import { listShapes } from '../src/shapes/registry';

/**
 * The shared model code keeps its own English, because the backend and its
 * tests read it. The English language file says the same things for the
 * interface. These tests hold the two together.
 */
const t = i18n.t;
const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20">
  <rect x="0.5" y="0.5" width="39" height="19" fill="none" stroke="#000" stroke-width="1"/>
  <rect id="text" x="14" y="10" width="20" height="6"/>
</svg>`;

describe('the English file and the shared code', () => {
  beforeAll(async () => {
    await startLanguage('en');
  });

  it('names every built-in shape as the shape does', () => {
    for (const shape of listShapes()) {
      expect(shapeName(t, shape), shape.id).toBe(shape.name);
      expect(shapeHint(t, shape), shape.id).toBe(shape.hint);
    }
    expect(Object.keys(en.shapes).sort()).toEqual(listShapes().map((s) => s.id).sort());
  });
  it('leaves a shape it does not know with the name it was given', () => {
    const custom = artworkShape({ id: 'art:mine', name: 'My cat', hint: 'Drawn by hand.', svg: SAMPLE, size: { min: 20, max: 200, default: 80 }, holeAnchors: ['top'], group: 'custom' });
    expect(shapeName(t, custom)).toBe('My cat');
    expect(shapeHint(t, custom)).toBe('Drawn by hand.');
  });
  it('has every parameter label a shape uses', () => {
    const labels = new Set<string>();
    for (const shape of listShapes()) for (const param of shape.params) labels.add(param.label);
    for (const label of labels) expect(Object.values(en.paramLabels), label).toContain(label);
    for (const label of labels) expect(paramLabel(t, label)).toBe(label);
    expect(Object.values(en.paramLabels).sort()).toEqual([...labels].sort());
    expect(paramLabel(t, 'Something else')).toBe('Something else');
    expect(unitLabel(t, 'mm')).toBe('mm');
    expect(unitLabel(t, '')).toBe('');
  });
  it('matches the font group labels', () => {
    for (const group of FONT_STYLES) expect(fontGroupLabel(t, group.style), group.style).toBe(group.label);
    expect(Object.keys(en.fonts.groups).sort()).toEqual(FONT_STYLES.map((g) => g.style).sort());
  });
  it('matches every model warning', () => {
    expect(en.warnings).toEqual(ISSUE_TEXT);
    for (const code of Object.keys(ISSUE_TEXT) as IssueCode[]) expect(issueText(t, { code })).toBe(ISSUE_TEXT[code]);
  });
  it('matches every artwork problem', () => {
    const cases = {
      empty: '<svg viewBox="0 0 1 1"></svg>',
      'too-large': SAMPLE.replace('</svg>', `<!--${'x'.repeat(200 * 1024)}--></svg>`),
      'too-detailed': `<svg viewBox="0 0 10 10"><path d="M0 0${'c1 0 1 1 0 1'.repeat(4000)}z"/></svg>`,
    } as const;
    for (const [problem, svg] of Object.entries(cases)) {
      const check = checkArtwork(svg);
      expect(check).toMatchObject({ ok: false, problem });
      if (!check.ok) expect(artworkProblemText(t, check.problem), problem).toBe(check.message);
    }
    expect(artworkProblemText(t, 'no-plate')).toBe(NO_PLATE);
    expect(Object.keys(en.artwork).sort()).toEqual(['empty', 'no-plate', 'too-detailed', 'too-large']);
  });
  it('matches every reason a design file is refused', () => {
    const refused = [
      parseDocument({ nothing: true }),
      parseDocument({ format: DOCUMENT_FORMAT, version: 99 }),
      parseDocument({ format: DOCUMENT_FORMAT, version: 1, spec: {}, artwork: { id: 'a', name: 'A', svg: '<svg viewBox="0 0 1 1"></svg>', size: { min: 20, max: 200, default: 80 }, holeAnchors: ['top'] } }),
      parseDocument({ format: DOCUMENT_FORMAT, version: 1, spec: {}, artwork: 42 }),
    ];
    expect(refused.map((r) => !r.ok && r.reason)).toEqual(['not-a-design', 'newer-version', 'bad-artwork', 'bad-artwork']);
    for (const parsed of refused) if (!parsed.ok) expect(documentProblemText(t, parsed), parsed.reason).toBe(parsed.message);
  });
  it('uses the default design\'s text as its sample', () => {
    expect(en.text.sample).toBe(defaultSpec().text.content);
  });
  it('matches the product copy in brand.config.json', () => {
    expect(en.brand.tagline).toBe(brand.tagline);
    expect(en.brand.description).toBe(brand.description);
    expect(en.brand.title).toBe(brand.title);
  });
});
