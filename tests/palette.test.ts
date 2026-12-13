import { describe, expect, it } from 'vitest';
import { brand, contrastInk, logoSvg, paletteCss } from '../src/brand';
import { previewColours } from '../src/viewer/palette';

describe('theme palettes', () => {
  it('defines the same roles for light and dark themes', () => {
    expect(Object.keys(brand.palette.light).sort()).toEqual(['background', 'primary', 'secondary', 'surface', 'text']);
    expect(Object.keys(brand.palette.dark).sort()).toEqual(Object.keys(brand.palette.light).sort());
  });

  it('picks readable contrasting ink for light and dark accents', () => {
    expect(contrastInk('#0E7490', '#1B8249')).toBe('#FFFFFF');
    expect(contrastInk('#7CC6FE', '#0FF4C6')).toBe('#0D1F1B');
  });

  it('emits CSS custom properties for both themes', () => {
    const css = paletteCss();
    expect(css).toContain(`:root{--brand-primary:${brand.palette.light.primary}`);
    expect(css).toContain(`--brand-text:${brand.palette.light.text}`);
    expect(css).toContain(`:root[data-theme='dark']{--brand-primary:${brand.palette.dark.primary}`);
    expect(css).toContain(`--brand-secondary:${brand.palette.dark.secondary}`);
    expect(css).toContain(`--brand-text:${brand.palette.dark.text}`);
    // Each theme's own block carries the ink that reads on that theme's accent colours.
    const [light, dark] = css.split(":root[data-theme='dark']");
    expect(light).toContain(`--brand-on-cta:${contrastInk(brand.palette.light.primary, brand.palette.light.secondary)}`);
    expect(dark).toContain(`--brand-on-cta:${contrastInk(brand.palette.dark.primary, brand.palette.dark.secondary)}`);
  });

  it('uses each theme palette in logoSvg and previewColours consistently', () => {
    for (const theme of ['light', 'dark'] as const) {
      const themePalette = brand.palette[theme];
      const svg = logoSvg(themePalette);
      expect(svg).toContain(`stop-color="${themePalette.primary}"`);
      expect(svg).toContain(`stop-color="${themePalette.secondary}"`);
      expect(svg).toContain(`stroke="${contrastInk(themePalette.primary, themePalette.secondary)}"`);

      const preview = previewColours(theme);
      expect(preview.background).toBe(themePalette.background);
      expect(preview.plate).toBe(themePalette.primary);
      expect(preview.text).toBe(contrastInk(themePalette.primary));
    }
  });
});
