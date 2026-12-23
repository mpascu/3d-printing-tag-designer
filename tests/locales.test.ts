import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { brand } from '../src/brand';
import { FONTS } from '../src/fonts/catalog';
import { missingGlyphs } from '../src/fonts/typeface';
import { LANGUAGES } from '../src/i18n/languages';
import en from '../src/i18n/locales/en.json';
import { pageTitle } from '../src/i18n/page';
import { DEFAULT_FONT } from '../src/model/spec';
import { loadFont } from './helpers';

/**
 * Every language file has to say everything the English one says, in a form
 * the app can use: the same messages, the same blanks to fill in, the same
 * markup, and every plural form its language has.
 */
type Messages = Record<string, string>;

function flatten(node: unknown, prefix = '', out: Messages = {}): Messages {
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (typeof value === 'string') out[prefix + key] = value;
    else flatten(value, `${prefix}${key}.`, out);
  }
  return out;
}

const PLURAL = /_(zero|one|two|few|many|other)$/;
const ENGLISH = flatten(en);
/** Messages that come in plural forms: named without the form. */
const PLURAL_BASES = Object.keys(ENGLISH).filter((key) => key.endsWith('_other')).map((key) => key.slice(0, -'_other'.length));
const isPluralForm = (key: string) => PLURAL.test(key) && PLURAL_BASES.includes(key.replace(PLURAL, ''));
const PLAIN_KEYS = Object.keys(ENGLISH).filter((key) => !isPluralForm(key)).sort();

/** The blanks in a message, by name: `{{count, number}}` is the blank `count`. */
const placeholders = (text: string) => [...new Set([...text.matchAll(/\{\{\s*([A-Za-z]+)[^}]*\}\}/g)].map((m) => m[1]))].sort();
const tags = (text: string) => [...text.matchAll(/<\/?[a-z]+>/g)].map((m) => m[0]).sort();
const inCode = (text: string) => [...text.matchAll(/<code>(.*?)<\/code>/g)].map((m) => m[1]);
/** Names that are the same in every language. */
const KEPT = ['3MF', 'STL', 'SVG', 'ZIP', 'QR', 'Google', 'GitHub', 'WebGL', '3dtag.app'];
const CYRILLIC = /[\u0400-\u04FF]/;

const load = (id: string): Messages => flatten(JSON.parse(readFileSync(`src/i18n/locales/${id}.json`, 'utf8')));

/**
 * The plural forms each language has, as the Unicode plural rules give them.
 * Written out here, not asked of the machine running the tests, so that a
 * different version of Node cannot change what the files are required to hold.
 */
const PLURAL_FORMS: Record<string, string[]> = {
  ca: ['one', 'many', 'other'],
  cs: ['one', 'few', 'many', 'other'],
  de: ['one', 'other'],
  es: ['one', 'many', 'other'],
  fr: ['one', 'many', 'other'],
  it: ['one', 'many', 'other'],
  hu: ['one', 'other'],
  nl: ['one', 'other'],
  nb: ['one', 'other'],
  pl: ['one', 'few', 'many', 'other'],
  'pt-BR': ['one', 'many', 'other'],
  sv: ['one', 'other'],
  tr: ['one', 'other'],
  ru: ['one', 'few', 'many', 'other'],
  uk: ['one', 'few', 'many', 'other'],
};

describe('language files', () => {
  it('are one per language, and no others', () => {
    expect(readdirSync('src/i18n/locales').sort()).toEqual(LANGUAGES.map((l) => `${l.id}.json`).sort());
  });

  for (const { id } of LANGUAGES.filter((l) => l.id !== 'en')) {
    describe(id, () => {
      const forms = PLURAL_FORMS[id];

      it('has the English messages and no others', () => {
        const messages = load(id);
        expect(Object.keys(messages).filter((key) => !isPluralForm(key)).sort()).toEqual(PLAIN_KEYS);
      });
      it('has every plural form its language uses, and only those', () => {
        expect(forms, 'add this language to PLURAL_FORMS').toBeDefined();
        const messages = load(id);
        for (const base of PLURAL_BASES) {
          const have = Object.keys(messages).filter((key) => isPluralForm(key) && key.replace(PLURAL, '') === base).map((key) => key.slice(base.length + 1));
          expect(have.sort(), base).toEqual([...forms].sort());
        }
      });
      it('keeps the blanks and the markup of every message', () => {
        const messages = load(id);
        for (const [key, text] of Object.entries(messages)) {
          const english = ENGLISH[key] ?? ENGLISH[`${key.replace(PLURAL, '')}_other`];
          if (english === undefined) continue; // reported by the tests above
          expect(placeholders(text), `${key}: blanks`).toEqual(placeholders(english));
          expect(tags(text), `${key}: markup`).toEqual(tags(english));
          expect(inCode(text), `${key}: code`).toEqual(inCode(english));
        }
      });
      it('has no empty or padded message', () => {
        for (const [key, text] of Object.entries(load(id))) {
          expect(text.trim().length, key).toBeGreaterThan(0);
          expect(text, key).toBe(text.trim());
        }
      });
      it('keeps the names that are the same everywhere', () => {
        const messages = load(id);
        for (const [key, english] of Object.entries(ENGLISH)) {
          for (const name of KEPT) if (english.includes(name) && messages[key] !== undefined) expect(messages[key], `${key}: ${name}`).toContain(name);
        }
      });
      it('is a translation, not a copy', () => {
        const messages = load(id);
        const same = Object.keys(messages).filter((key) => messages[key] === ENGLISH[key] && /\p{L}{4,}/u.test(messages[key]));
        expect(same.length, same.join(', ')).toBeLessThan(30);
      });
      it('has a tab title that fits a search result', () => {
        const messages = load(id);
        expect(pageTitle({ name: brand.name, title: messages['brand.title'] }).length).toBeLessThanOrEqual(65);
        expect(messages['brand.description'].length).toBeLessThanOrEqual(170);
        // The privacy page is a page of its own, with a title and description of its own.
        expect(pageTitle({ name: brand.name, title: messages['privacy.title'] }).length).toBeLessThanOrEqual(65);
        expect(messages['privacy.description'].length).toBeLessThanOrEqual(170);
      });
      it('has a sample tag that fits and that its font can draw', () => {
        const messages = load(id);
        const sample = messages['text.sample'];
        expect(sample.length).toBeLessThanOrEqual(16);
        expect(sample).toMatch(/^\S.* \| .*\S$/);
        expect(CYRILLIC.test(sample)).toBe(id === 'ru' || id === 'uk');
        const font = CYRILLIC.test(sample) ? FONTS.find((f) => f.cyrillic)!.id : DEFAULT_FONT;
        expect(missingGlyphs(loadFont(font), sample)).toEqual([]);
        // The hints for the text boxes keep the syntax they explain.
        expect(messages['text.samplePlaceholder']).toContain(' | ');
        expect(messages['text.batchPlaceholder']).toMatch(/,.*\|.*\n.*\/\//s);
      });
    });
  }
});
