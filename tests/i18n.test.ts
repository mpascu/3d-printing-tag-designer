import { beforeAll, describe, expect, it } from 'vitest';
import { apiErrorText } from '../src/backend/errors';
import i18n, { initI18n, readSavedLanguage, setLanguage, startLanguage, wantedLanguage } from '../src/i18n';
import { formatInputNumber, formatNumber, parseDecimal } from '../src/i18n/format';
import en from '../src/i18n/locales/en.json';

describe('starting a language', () => {
  it('starts in English when the language file fails to load', async () => {
    expect(await startLanguage('de', () => Promise.reject(new Error('offline')))).toBe('en');
    expect(i18n.language).toBe('en');
    expect(i18n.t('brand.title')).toBe(en.brand.title);
  });
  it('activates a loaded language and falls back to English for a missing key', async () => {
    expect(await startLanguage('de', async () => ({ brand: { title: 'Titel' } }))).toBe('de');
    expect(i18n.language).toBe('de');
    expect(i18n.t('brand.title')).toBe('Titel');
    expect(i18n.t('brand.tagline')).toBe(en.brand.tagline);
  });
  it('loads a language only once', async () => {
    let loads = 0;
    const load = async () => {
      loads++;
      return { brand: { title: 'Titre' } };
    };
    await startLanguage('fr', load);
    await startLanguage('en');
    await startLanguage('fr', load);
    expect(loads).toBe(1);
    expect(i18n.t('brand.title')).toBe('Titre');
  });
});

describe('starting when things go wrong', () => {
  it('gives up on a language file that never arrives, and starts in English', async () => {
    i18n.removeResourceBundle('nl', 'translation');
    const never = () => new Promise<Record<string, unknown>>(() => {});
    expect(await startLanguage('nl', never, 20)).toBe('en');
    expect(i18n.language).toBe('en');
  });
  it('starts in English rather than not at all when the browser cannot be asked', async () => {
    // Here there is no window, address or navigator at all: the worst a browser could do.
    expect(wantedLanguage()).toBe('en');
    expect(await initI18n()).toBe('en');
  });
});

describe('switching language', () => {
  it('stays in the language in use when the new one cannot be loaded', async () => {
    i18n.addResourceBundle('de', 'translation', { brand: { title: 'Titel' } }, true, true);
    await startLanguage('de');
    i18n.removeResourceBundle('it', 'translation');
    expect(await setLanguage('it', { load: () => Promise.reject(new Error('gone')) })).toBe('de');
    expect(i18n.language).toBe('de');
    expect(i18n.t('brand.title')).toBe('Titel');
  });
  it('switches when the new one loads', async () => {
    i18n.removeResourceBundle('it', 'translation');
    expect(await setLanguage('it', { load: async () => ({ brand: { title: 'Titolo' } }) })).toBe('it');
    expect(i18n.t('brand.title')).toBe('Titolo');
    await startLanguage('en');
  });
});

describe('the saved choice', () => {
  it('is read without throwing', () => {
    expect(
      readSavedLanguage({
        getItem: () => {
          throw new Error('blocked');
        },
      }),
    ).toBeNull();
    expect(readSavedLanguage(null)).toBeNull();
    expect(readSavedLanguage({ getItem: () => 'fr' })).toBe('fr');
  });
});

describe('numbers', () => {
  beforeAll(async () => {
    await startLanguage('de', async () => ({}));
  });
  it('are shown the way the language writes them', async () => {
    await startLanguage('de');
    expect(formatInputNumber(1.5)).toBe('1,5');
    expect(formatInputNumber(1000)).toBe('1000');
    expect(formatNumber(12345)).toBe('12.345');
    await startLanguage('en');
    expect(formatInputNumber(1.5)).toBe('1.5');
    expect(formatInputNumber(1000)).toBe('1000');
  });
  it('are read with a comma or a point, in any language', () => {
    for (const [text, value] of [['1,5', 1.5], ['1.5', 1.5], [' 20 ', 20], ['-3,25', -3.25], ['\u22123,5', -3.5], ['.5', 0.5]] as const) {
      expect(parseDecimal(text), text).toBe(value);
    }
    for (const text of ['', 'abc', '1,5,2', '1 000', '1e3', '-']) expect(parseDecimal(text), text).toBeNull();
  });
  it('survive a round trip through a number field in every language', async () => {
    const { LANGUAGES } = await import('../src/i18n/languages');
    for (const l of LANGUAGES) {
      await startLanguage(l.id, async () => ({}));
      for (const value of [0, 1.5, -2.25, 1000, 0.8]) expect(parseDecimal(formatInputNumber(value)), `${l.id} ${value}`).toBe(value);
    }
    await startLanguage('en');
  });
});

describe('errors from the server', () => {
  beforeAll(async () => {
    await startLanguage('en');
  });
  it('are worded by their code, then their status, then the server, then the caller', () => {
    expect(apiErrorText('design-limit', 403, 'You have reached the limit of 20 saved designs.', 'errors.save')).toBe(en.errors.api['design-limit']);
    expect(apiErrorText('ip-limit', 429, 'x', 'errors.generate')).toBe(en.errors.status['429']);
    expect(apiErrorText('not-found', 404, 'This design could not be found.', 'errors.openDesign')).toBe(en.errors.status['404']);
    expect(apiErrorText('server-error', 500, 'Something went wrong. Please try again.', 'errors.save')).toBe(en.errors.status.server);
    expect(apiErrorText('weird', 400, 'Server says no.', 'errors.save')).toBe('Server says no.');
    expect(apiErrorText('network', 0, null, 'errors.save')).toBe(en.errors.save);
    expect(apiErrorText('api-error', 400, '   ', 'errors.rename')).toBe(en.errors.rename);
  });
  it('tell someone who has not signed in that signing in gives them more room', () => {
    const anonymous = { anonymous: true };
    expect(apiErrorText('design-limit', 403, 'x', 'errors.save', anonymous)).toBe(en.errors.api['design-limit-anonymous']);
    expect(apiErrorText('user-limit', 429, 'x', 'errors.generate', anonymous)).toBe(en.errors.api['user-limit-anonymous']);
    expect(en.errors.api['design-limit-anonymous']).toMatch(/sign in/i);
    expect(en.errors.api['user-limit-anonymous']).toMatch(/sign in/i);
    // Someone signed in is not told to sign in, and other errors read the same for everyone.
    expect(apiErrorText('design-limit', 403, 'x', 'errors.save', { anonymous: false })).toBe(en.errors.api['design-limit']);
    expect(apiErrorText('too-large', 413, 'x', 'errors.save', anonymous)).toBe(en.errors.api['too-large']);
    expect(apiErrorText('ip-limit', 429, 'x', 'errors.generate', anonymous)).toBe(en.errors.status['429']);
  });
  it('never state a number or a limit of their own', () => {
    for (const [code, text] of Object.entries(en.errors.api)) expect(text, code).not.toMatch(/\d/);
  });
  it('follow the language', async () => {
    // Earlier tests already loaded German, and a language is loaded once, so its words are added here directly.
    i18n.addResourceBundle('de', 'translation', { errors: { api: { suspended: 'Gesperrt.' } } }, true, true);
    await startLanguage('de');
    expect(apiErrorText('suspended', 403, 'Your account is suspended.', 'errors.save')).toBe('Gesperrt.');
    await startLanguage('en');
  });
});
