/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { brand, logoDataUri, paletteCss } from './src/brand.ts';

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

export default defineConfig({
  plugins: [react(), brandHtml()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
