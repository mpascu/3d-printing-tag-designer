import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSpec } from '../src/model/spec';
import { categoryOfShape } from '../src/shapes/category';

const { capture, setInternalOrTestUser } = vi.hoisted(() => ({ capture: vi.fn(), setInternalOrTestUser: vi.fn() }));
vi.mock('posthog-js', () => ({ default: { capture, setInternalOrTestUser } }));

/** The module as a freshly loaded page has it, in a build with or without the PostHog settings. */
async function load(enabled = true) {
  vi.resetModules();
  vi.stubEnv('VITE_POSTHOG_KEY', enabled ? 'phc_test' : '');
  vi.stubEnv('VITE_POSTHOG_HOST', enabled ? 'https://posthog.example' : '');
  return import('../src/analytics');
}

const noColours = { plate: null, text: null };

beforeEach(() => {
  capture.mockClear();
  setInternalOrTestUser.mockClear();
});

describe('what is sent', () => {
  it('sends nothing in a build without the PostHog settings', async () => {
    const { track, trackSetting } = await load(false);
    track('design_reset');
    trackSetting('text', 'size');
    expect(capture).not.toHaveBeenCalled();
  });
  it('reports a setting once per visit, however often it changes', async () => {
    const { trackSetting } = await load();
    for (let i = 0; i < 50; i++) trackSetting('text', 'size');
    trackSetting('text', 'height');
    trackSetting('extras', 'size');
    expect(capture.mock.calls).toEqual([
      ['setting_adjusted', { panel: 'text', setting: 'size' }],
      ['setting_adjusted', { panel: 'text', setting: 'height' }],
      ['setting_adjusted', { panel: 'extras', setting: 'size' }],
    ]);
  });
  it('reports each use of the preview once per visit', async () => {
    const { trackPreview } = await load();
    trackPreview('moved');
    trackPreview('moved');
    trackPreview('reset');
    expect(capture.mock.calls.map(([, properties]) => properties)).toEqual([{ action: 'moved' }, { action: 'reset' }]);
  });
});

describe('leaving our own visits out', () => {
  const visit = async (href: string, enabled = true) => {
    const replaceState = vi.fn();
    vi.stubGlobal('window', { location: { href }, history: { state: null, replaceState } });
    const { markInternalVisitor } = await load(enabled);
    markInternalVisitor();
    vi.unstubAllGlobals();
    return replaceState.mock.calls.map(([, , address]) => address);
  };
  it('marks the browser and tidies the address, keeping the rest of it', async () => {
    expect(await visit('https://3dtag.app/de/?internal&d=abc#top')).toEqual(['/de/?d=abc#top']);
    expect(setInternalOrTestUser).toHaveBeenCalledTimes(1);
  });
  it('leaves every other visitor alone', async () => {
    expect(await visit('https://3dtag.app/?d=internal')).toEqual([]);
    expect(await visit('https://3dtag.app/?internal', false)).toEqual([]);
    expect(setInternalOrTestUser).not.toHaveBeenCalled();
  });
});

describe('how a design is described', () => {
  it('never includes what the visitor wrote', async () => {
    const { designProperties } = await load();
    const spec = defaultSpec();
    const described = designProperties({ ...spec, text: { ...spec.text, content: 'Grandma 555-0100' } }, noColours);
    expect(described.has_text).toBe(true);
    expect(JSON.stringify(described)).not.toMatch(/Grandma|555/);
  });
  it('takes the text from the list in a batch', async () => {
    const { designProperties } = await load();
    const spec = defaultSpec();
    const blank = { ...spec, text: { ...spec.text, content: ' ' } };
    expect(designProperties(blank, noColours).has_text).toBe(false);
    expect(designProperties(blank, noColours, ['Ana', 'Bo']).has_text).toBe(true);
  });
  it('does not count a border on a shape that cannot have one', async () => {
    const { designProperties } = await load();
    const { listShapes } = await import('../src/shapes/registry');
    const plain = listShapes().find((s) => s.border === false)!;
    const spec = { ...defaultSpec(), border: { ...defaultSpec().border, enabled: true } };
    expect(designProperties(spec, noColours).has_border).toBe(true);
    expect(designProperties({ ...spec, shape: { id: plain.id, params: {} } }, noColours).has_border).toBe(false);
  });
  it('says when a colour was picked', async () => {
    const { designProperties } = await load();
    expect(designProperties(defaultSpec(), noColours).has_custom_colours).toBe(false);
    expect(designProperties(defaultSpec(), { plate: null, text: '#ff0000' }).has_custom_colours).toBe(true);
  });
});

describe('the tab a shape is under', () => {
  it('follows the kind of shape', () => {
    expect(['rectangle', 'star', 'tag', 'contour', 'heart', 'sweater'].map(categoryOfShape)).toEqual([
      'geometric', 'geometric', 'labels', 'labels', 'objects', 'objects',
    ]);
  });
});
