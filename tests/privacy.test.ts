import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { brand } from '../src/brand';
import en from '../src/i18n/locales/en.json';
import { pageTitle } from '../src/i18n/page';
import { STORED } from '../src/state/stored';

/**
 * The privacy page says what the app keeps in the browser. These tests hold
 * what it says to what the code does.
 */
const LIST = join('src', 'state', 'stored.ts');
/** The palette tool is left out of a production build, and what it stores with it. */
const DEVELOPMENT_ONLY = join('src', 'dev');

function sourceFiles(path: string): string[] {
  if (!statSync(path).isDirectory()) return /\.tsx?$/.test(path) ? [path] : [];
  return readdirSync(path).flatMap((name) => sourceFiles(join(path, name)));
}

describe('what the privacy page says is kept in the browser', () => {
  it('lists every key the app stores under, and none it does not', () => {
    const used = new Set<string>();
    for (const file of sourceFiles('src')) {
      if (file === LIST || file.startsWith(DEVELOPMENT_ONLY)) continue;
      for (const match of readFileSync(file, 'utf8').matchAll(/['"`](tag-generator:[a-z0-9:-]+)['"`]/g)) used.add(match[1]);
    }
    expect(used.size).toBeGreaterThan(3);
    expect(STORED.map((item) => item.key).filter((key) => key.startsWith('tag-generator:')).sort()).toEqual([...used].sort());
  });
  it('says what each one is, once', () => {
    expect(STORED.map((item) => item.what).sort()).toEqual(Object.keys(en.privacy.device.items).sort());
    expect(new Set(STORED.map((item) => item.key)).size).toBe(STORED.length);
  });
  it('keeps what only the backend needs out of a static build', () => {
    expect(STORED.filter((item) => !item.connected).map((item) => item.what)).toEqual(['design', 'language', 'tour', 'artworks']);
  });
  it('has a tab title and a description that fit a search result', () => {
    expect(pageTitle({ name: brand.name, title: en.privacy.title }).length).toBeLessThanOrEqual(65);
    expect(en.privacy.description.length).toBeLessThanOrEqual(170);
  });
  it('names who runs the site and where to write to', () => {
    expect(brand.operator.trim().length).toBeGreaterThan(0);
    expect(brand.contactEmail).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
  });
});
