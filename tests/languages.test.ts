import { describe, expect, it } from 'vitest';
import {
  addressFor,
  DEFAULT_LANGUAGE,
  isLanguageId,
  languageFromPath,
  LANGUAGES,
  matchLanguage,
  pageFromPath,
  PAGES,
  pathForLanguage,
  resolveLanguage,
} from '../src/i18n/languages';

describe('language list', () => {
  it('lists 16 languages, English first, each with a unique lower-case slug', () => {
    expect(LANGUAGES.map((l) => l.id)).toEqual(['en', 'ca', 'cs', 'de', 'es', 'fr', 'it', 'hu', 'nl', 'nb', 'pl', 'pt-BR', 'sv', 'tr', 'ru', 'uk']);
    expect(DEFAULT_LANGUAGE).toBe('en');
    expect(LANGUAGES[0].slug).toBe('');
    const slugs = LANGUAGES.map((l) => l.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const l of LANGUAGES) {
      expect(l.slug, l.id).toBe(l.slug.toLowerCase());
      expect(l.name.trim().length, l.id).toBeGreaterThan(0);
    }
  });
  it('recognises its own ids and nothing else', () => {
    expect(isLanguageId('pt-BR')).toBe(true);
    for (const bad of ['pt-br', 'xx', '', null, 3, undefined]) expect(isLanguageId(bad)).toBe(false);
  });
});

describe('addresses', () => {
  it('reads the language from the address', () => {
    expect(languageFromPath('/')).toBeNull();
    expect(languageFromPath('/de/')).toBe('de');
    expect(languageFromPath('/de')).toBe('de');
    expect(languageFromPath('/DE/')).toBe('de');
    expect(languageFromPath('/de/index.html')).toBe('de');
    expect(languageFromPath('/pt-br/')).toBe('pt-BR');
    expect(languageFromPath('/no/')).toBe('nb');
    expect(languageFromPath('/nb/')).toBeNull();
    expect(languageFromPath('/en/')).toBeNull();
    expect(languageFromPath('/design/')).toBeNull();
    expect(languageFromPath('/app/fr/', '/app/')).toBe('fr');
    expect(languageFromPath('/app/', '/app/')).toBeNull();
  });
  it('gives each language its folder and English the root', () => {
    expect(pathForLanguage('en')).toBe('/');
    expect(pathForLanguage('de')).toBe('/de/');
    expect(pathForLanguage('pt-BR')).toBe('/pt-br/');
    expect(pathForLanguage('uk', '/app/')).toBe('/app/uk/');
    for (const l of LANGUAGES) expect(languageFromPath(pathForLanguage(l.id)) ?? 'en', l.id).toBe(l.id);
  });
  it('reads the page from the address, after the language', () => {
    expect(pageFromPath('/')).toBe('app');
    expect(pageFromPath('/de/')).toBe('app');
    expect(pageFromPath('/privacy/')).toBe('privacy');
    expect(pageFromPath('/privacy')).toBe('privacy');
    expect(pageFromPath('/Privacy/index.html')).toBe('privacy');
    expect(pageFromPath('/de/privacy/')).toBe('privacy');
    expect(pageFromPath('/pt-br/privacy')).toBe('privacy');
    expect(pageFromPath('/app/no/privacy/', '/app/')).toBe('privacy');
    // Not a page: a folder nobody made, or the word somewhere it does not belong.
    expect(pageFromPath('/design/')).toBe('app');
    expect(pageFromPath('/design/privacy/')).toBe('app');
    expect(pageFromPath('/de/fr/privacy/')).toBe('app');
    // A page is not mistaken for a language.
    expect(languageFromPath('/privacy/')).toBeNull();
  });
  it('gives each page a folder inside its language', () => {
    expect(pathForLanguage('en', '/', 'privacy')).toBe('/privacy/');
    expect(pathForLanguage('de', '/', 'privacy')).toBe('/de/privacy/');
    expect(pathForLanguage('pt-BR', '/app/', 'privacy')).toBe('/app/pt-br/privacy/');
    expect(pathForLanguage('de', '/', 'app')).toBe('/de/');
    const languageSlugs: string[] = LANGUAGES.map((l) => l.slug);
    for (const page of PAGES) {
      // A page named like a language would be read as that language.
      expect(languageSlugs.filter(Boolean), page.id).not.toContain(page.slug);
      for (const l of LANGUAGES) {
        const path = pathForLanguage(l.id, '/', page.id);
        expect(pageFromPath(path), path).toBe(page.id);
        expect(languageFromPath(path) ?? 'en', path).toBe(l.id);
      }
    }
  });
  it('builds the address to move to, keeping query and hash', () => {
    expect(addressFor('de', { pathname: '/', search: '?d=abc', hash: '#x' })).toBe('/de/?d=abc#x');
    expect(addressFor('de', { pathname: '/', search: '?code=1', hash: '#access_token=t' })).toBe('/de/?code=1#access_token=t');
    expect(addressFor('en', { pathname: '/de/', search: '', hash: '' })).toBe('/');
    expect(addressFor('de', { pathname: '/de/', search: '?d=1', hash: '' })).toBeNull();
    expect(addressFor('de', { pathname: '/de', search: '', hash: '' })).toBe('/de/');
    expect(addressFor('en', { pathname: '/', search: '?d=1', hash: '' })).toBeNull();
  });
  it('stays on the same page when the language changes', () => {
    expect(addressFor('de', { pathname: '/privacy/', search: '', hash: '' })).toBe('/de/privacy/');
    expect(addressFor('en', { pathname: '/de/privacy/', search: '', hash: '#rights' })).toBe('/privacy/#rights');
    expect(addressFor('fr', { pathname: '/de/privacy', search: '', hash: '' })).toBe('/fr/privacy/');
    expect(addressFor('de', { pathname: '/de/privacy/', search: '', hash: '' })).toBeNull();
  });
});

describe('choosing a language', () => {
  it('matches browser languages, exact before base', () => {
    expect(matchLanguage(['pt-PT'])).toBe('pt-BR');
    expect(matchLanguage(['es-MX', 'en'])).toBe('es');
    expect(matchLanguage(['ES-es'])).toBe('es');
    expect(matchLanguage(['ca-ES-valencia'])).toBe('ca');
    expect(matchLanguage(['zh-CN', 'en-US'])).toBe('en');
    expect(matchLanguage(['da-DK', 'sv'])).toBe('sv');
    // Norwegian goes by three names.
    for (const tag of ['nb-NO', 'no', 'no-NO', 'nn-NO']) expect(matchLanguage([tag, 'sv']), tag).toBe('nb');
    expect(matchLanguage(['zh-CN', 'ja'])).toBeNull();
    expect(matchLanguage([])).toBeNull();
  });
  it('resolves address, then saved choice, then browser, then English', () => {
    const r = (pathname: string, saved: string | null, browser: string[]) => resolveLanguage({ pathname, saved, browser });
    expect(r('/de/', 'fr', ['es'])).toBe('de');
    expect(r('/', 'fr', ['es'])).toBe('fr');
    // An explicit English choice beats the browser's language.
    expect(r('/', 'en', ['de'])).toBe('en');
    expect(r('/', null, ['de-AT'])).toBe('de');
    expect(r('/', null, ['ja'])).toBe('en');
    for (const junk of ['xx', '', 'EN ', 'de;drop']) expect(r('/', junk, ['it']), junk).toBe('it');
  });
});
