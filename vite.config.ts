/// <reference types="vitest/config" />
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { brand, logoDataUri, paletteCss } from './src/brand.ts';
import { FONTS } from './src/fonts/catalog.ts';
import { fontPreview } from './src/fonts/preview.ts';
import type { Typeface } from './src/fonts/typeface.ts';
import { LANGUAGES, PAGES, pathForLanguage, type LanguageId, type PageId } from './src/i18n/languages.ts';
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
 * Puts the Google tag in the page's head when VITE_GOOGLE_TAG_ID is set. The
 * other pages are made from the root one, so they all carry it.
 */
function googleTag(): Plugin {
  let id: string | undefined;
  return {
    name: 'google-tag',
    configResolved(config) {
      id = config.env.VITE_GOOGLE_TAG_ID;
    },
    transformIndexHtml() {
      if (!id) return;
      return [
        {
          tag: 'script',
          attrs: { async: true, src: `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}` },
          injectTo: 'head',
        },
        {
          tag: 'script',
          children: `
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
    `,
          injectTo: 'head',
        },
      ];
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
 * search in its own language. The privacy page gets the same, in a folder
 * inside each language's (`privacy/index.html`, `de/privacy/index.html`, ...).
 * The script is the same on every one: it reads the address to tell which
 * page and language to show.
 *
 * The host has to serve a folder's `index.html` for the folder's address.
 */
function languagePages(): Plugin {
  let building = false;
  let outDir = 'dist';
  let base = '/';
  type Words = { title?: string; description?: string };
  /** Where each page's title and description are in a language file. */
  const section: Record<PageId, 'brand' | 'privacy'> = { app: 'brand', privacy: 'privacy' };
  const english = JSON.parse(readFileSync(resolve('src/i18n/locales/en.json'), 'utf8')) as Record<'brand' | 'privacy', Required<Words>>;
  /** A page's words in one language, falling back to English for a language that has no file yet. */
  const copyFor = (id: LanguageId, page: PageId = 'app'): PageCopy => {
    const file = resolve('src/i18n/locales', `${id}.json`);
    const words = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Partial<Record<'brand' | 'privacy', Words>>) : {};
    const own = words[section[page]];
    return { id, name: brand.name, title: own?.title ?? english[section[page]].title, description: own?.description ?? english[section[page]].description };
  };
  return {
    name: 'language-pages',
    configResolved(config) {
      building = config.command === 'build';
      outDir = resolve(config.root, config.build.outDir);
      base = config.base;
    },
    buildStart() {
      // The privacy page names who runs the site. A fork, or a first deployment, has to say who that is.
      if (building && (/^YOUR /.test(brand.operator) || brand.contactEmail.endsWith('@example.com'))) {
        this.warn('brand.config.json still has the placeholder "operator" and "contactEmail". The privacy page shows them: set them before publishing.');
      }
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
      for (const page of PAGES) {
        for (const language of LANGUAGES) {
          const folder = pathForLanguage(language.id, '', page.id);
          // The app in English is the root page itself.
          if (!folder) continue;
          mkdirSync(join(outDir, folder), { recursive: true });
          writeFileSync(join(outDir, folder, 'index.html'), localizePage(html, copyFor(language.id, page.id), brand.url || null, base, page.id));
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), brandHtml(), googleTag(), fontPreviews(), languagePages()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
