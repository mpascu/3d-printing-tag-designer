/// <reference types="vitest/config" />
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { brand, logoDataUri, paletteCss } from './src/brand.ts';
import { FONTS } from './src/fonts/catalog.ts';
import { fontPreview } from './src/fonts/preview.ts';
import type { Typeface } from './src/fonts/typeface.ts';
import { LANGUAGES, type LanguageId } from './src/i18n/languages.ts';
import { localizePage, type PageCopy } from './src/i18n/page.ts';

/** Fills %BRAND_*% placeholders in index.html (name, copy, tab icon, palette) from brand.config.json. */
function brandHtml(): Plugin {
  return {
    name: 'brand-html',
    // Runs before Vite reads the page, so the palette is in place when the inline style is processed.
    transformIndexHtml: {
      order: 'pre',
      handler: (html) =>
        html
          .replaceAll('%BRAND_NAME%', brand.name)
          .replaceAll('%BRAND_SHORT_NAME%', brand.shortName)
          .replaceAll('%BRAND_DESCRIPTION%', brand.description)
          .replaceAll('%BRAND_ICON%', logoDataUri())
          .replaceAll('%BRAND_PALETTE%', paletteCss()),
    },
  };
}

/**
 * Generates compact SVG outlines of every font's name from public/fonts/*.json
 * as a lazy-loadable virtual module, so the font picker renders every font in
 * its own typeface with zero external requests.
 */
function fontPreviews(): Plugin {
  const virtualId = 'virtual:font-previews';
  const resolvedId = `\0${virtualId}`;
  return {
    name: 'font-previews',
    resolveId(id) {
      if (id === virtualId) return resolvedId;
    },
    load(id) {
      if (id !== resolvedId) return;
      const out: Record<string, ReturnType<typeof fontPreview>> = {};
      for (const f of FONTS) {
        const raw = readFileSync(resolve('public/fonts', `${f.id}.json`), 'utf8');
        out[f.id] = fontPreview(JSON.parse(raw) as Typeface, f.name);
      }
      return `export default ${JSON.stringify(out)};`;
    },
  };
}

/**
 * Gives every language a page of its own: the built `index.html` copied into
 * a folder per language (`de/index.html`, ...) with that language's title and
 * description, and with links between all of them, so each can be found by a
 * search in its own language. The app itself is the same on every one.
 *
 * The host has to serve a folder's `index.html` for the folder's address.
 */
function languagePages(): Plugin {
  let building = false;
  let outDir = 'dist';
  let base = '/';
  const english = JSON.parse(readFileSync(resolve('src/i18n/locales/en.json'), 'utf8')) as { brand: { title: string; description: string } };
  /** The page's words in one language, falling back to English for a language that has no file yet. */
  const copyFor = (id: LanguageId): PageCopy => {
    const file = resolve('src/i18n/locales', `${id}.json`);
    const words = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { brand?: { title?: string; description?: string } }) : {};
    return { id, name: brand.name, title: words.brand?.title ?? english.brand.title, description: words.brand?.description ?? english.brand.description };
  };
  return {
    name: 'language-pages',
    configResolved(config) {
      building = config.command === 'build';
      outDir = resolve(config.root, config.build.outDir);
      base = config.base;
    },
    // The root page is the English one, in development as well as when built.
    transformIndexHtml: {
      order: 'post',
      handler: (html) => localizePage(html, copyFor('en'), brand.url || null, base),
    },
    // Once the root page is written, with its scripts in place, the others are made from it.
    closeBundle() {
      const root = join(outDir, 'index.html');
      if (!building || !existsSync(root)) return;
      const html = readFileSync(root, 'utf8');
      for (const language of LANGUAGES) {
        if (!language.slug) continue;
        mkdirSync(join(outDir, language.slug), { recursive: true });
        writeFileSync(join(outDir, language.slug, 'index.html'), localizePage(html, copyFor(language.id), brand.url || null, base));
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), brandHtml(), fontPreviews(), languagePages()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
