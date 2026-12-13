/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { brand, logoDataUri, paletteCss } from './src/brand.ts';
import { FONTS } from './src/fonts/catalog.ts';
import { fontPreview } from './src/fonts/preview.ts';
import type { Typeface } from './src/fonts/typeface.ts';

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

export default defineConfig({
  plugins: [react(), brandHtml(), fontPreviews()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
