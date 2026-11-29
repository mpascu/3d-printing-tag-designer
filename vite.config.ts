/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import brand from './brand.config.json' with { type: 'json' };

/** Fills %BRAND_*% placeholders in index.html from brand.config.json. */
function brandHtml(): Plugin {
  return {
    name: 'brand-html',
    transformIndexHtml(html) {
      return html
        .replaceAll('%BRAND_NAME%', brand.name)
        .replaceAll('%BRAND_SHORT_NAME%', brand.shortName)
        .replaceAll('%BRAND_DESCRIPTION%', brand.description);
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
