import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSpec } from '../src/model/spec';
import { categoryOfShape } from '../src/shapes/category';

const { capture, setInternalOrTestUser } = vi.hoisted(() => ({ capture: vi.fn(), setInternalOrTestUser: vi.fn() }));
vi.mock('posthog-js', () => ({ default: { capture, setInternalOrTestUser } }));

/** The module as a freshly loaded page has it, in a build with or without the PostHog and Google Ads settings. */
async function load(enabled = true, ads: { tagId?: string; signupConversion?: string } = {}) {
  vi.resetModules();
  vi.stubEnv('VITE_POSTHOG_KEY', enabled ? 'phc_test' : '');
  vi.stubEnv('VITE_POSTHOG_HOST', enabled ? 'https://posthog.example' : '');
  vi.stubEnv('VITE_GOOGLE_TAG_ID', ads.tagId ?? '');
  vi.stubEnv('VITE_GOOGLE_ADS_SIGNUP_CONVERSION', ads.signupConversion ?? '');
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
    track('user_signed_out');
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

describe('Google Ads registration conversion', () => {
  const sendTo = 'AW-994084745/dDqxCKetqwIQiY-C2gM';

  it('fires on user_registered when both Google Ads settings are present, even without PostHog', async () => {
    const gtag = vi.fn();
    vi.stubGlobal('window', { gtag });
    try {
      const { track } = await load(false, { tagId: 'AW-994084745', signupConversion: sendTo });
      track('user_signed_in', { provider: 'google' });
      expect(gtag).not.toHaveBeenCalled();

      track('user_registered', { provider: 'email' });
      expect(gtag).toHaveBeenCalledTimes(1);
      expect(gtag).toHaveBeenCalledWith('event', 'conversion', {
        send_to: sendTo,
        value: 1.0,
        currency: 'EUR',
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does nothing when the tag or conversion target is unset, or gtag is blocked', async () => {
    const gtag = vi.fn();
    vi.stubGlobal('window', { gtag });
    try {
      const missingTag = await load(false, { signupConversion: sendTo });
      missingTag.track('user_registered', { provider: 'email' });
      const missingTarget = await load(false, { tagId: 'AW-994084745' });
      missingTarget.track('user_registered', { provider: 'google' });
      expect(gtag).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }

    vi.stubGlobal('window', {});
    try {
      const blocked = await load(false, { tagId: 'AW-994084745', signupConversion: sendTo });
      expect(() => blocked.track('user_registered', { provider: 'email' })).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('detecting a new Google registration', () => {
  it('recognises a newly created Google identity and ignores returning sign-ins', async () => {
    const { isNewGoogleRegistration } = await import('../src/backend/auth');
    const identity = (provider: string, created_at: string, last_sign_in_at?: string) => ({
      id: 'id-1',
      user_id: 'user-1',
      identity_id: 'ident-1',
      provider,
      created_at,
      ...(last_sign_in_at ? { last_sign_in_at } : {}),
    });

    expect(
      isNewGoogleRegistration({
        is_anonymous: false,
        identities: [identity('google', '2026-12-24T12:00:00Z', '2026-12-24T12:00:03Z')],
      }),
    ).toBe(true);

    expect(
      isNewGoogleRegistration({
        is_anonymous: false,
        identities: [identity('google', '2026-12-20T12:00:00Z', '2026-12-24T12:00:00Z')],
      }),
    ).toBe(false);

    expect(
      isNewGoogleRegistration({
        is_anonymous: false,
        identities: [identity('email', '2026-12-24T12:00:00Z', '2026-12-24T12:00:00Z')],
      }),
    ).toBe(false);

    expect(
      isNewGoogleRegistration({
        is_anonymous: true,
        identities: [identity('google', '2026-12-24T12:00:00Z', '2026-12-24T12:00:00Z')],
      }),
    ).toBe(false);

    const now = Date.parse('2026-12-24T12:01:00Z');
    expect(
      isNewGoogleRegistration({ is_anonymous: false, identities: [identity('google', '2026-12-24T12:00:30Z')] }, now),
    ).toBe(true);
    expect(
      isNewGoogleRegistration({ is_anonymous: false, identities: [identity('google', '2026-12-24T11:50:00Z')] }, now),
    ).toBe(false);
  });
});
