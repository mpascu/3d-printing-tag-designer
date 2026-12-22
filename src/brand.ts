import config from '../brand.config.json' with { type: 'json' };

/**
 * The product name, copy and colours live in brand.config.json at the project
 * root. Everything that shows them (page title, header, logo, stylesheet,
 * 3D preview, export metadata) reads them from here, so a rename or a new
 * palette is a one-file change.
 *
 * Light and dark themes each define the same five roles, and every role maps
 * to the same places in both themes:
 *   primary     UI accents (active items, sliders, switches, focus rings), gradient start, default tag base
 *   secondary   gradient end for the download button and logo
 *   text        body and label text (muted text, icons and borders derive from it)
 *   surface     sidebar, top bar, export bar and inputs
 *   background  the backdrop behind the 3D preview (grid lines derive from it)
 */
export const brand = config;

export type ThemePalette = typeof brand.palette.light;
export type PaletteRole = keyof ThemePalette;
export type BrandPalette = typeof brand.palette;
/**
 * Light or dark. It lives here, not with the app's state, because the viewer
 * uses it too, and the viewer is built on its own by the backend's admin app:
 * nothing it refers to, even as a type, may lead to the rest of the app.
 */
export type Theme = keyof BrandPalette;

/** Relative luminance (0 = black, 1 = white) for a #rrggbb hex colour. */
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const channel = (byte: number) => {
    const s = byte / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** Dark or white lettering, whichever has higher WCAG contrast on the given colour(s). */
export function contrastInk(...colours: string[]): string {
  const avg = colours.reduce((sum, c) => sum + luminance(c), 0) / colours.length;
  const onWhite = (1 + 0.05) / (avg + 0.05);
  const onDark = (avg + 0.05) / (0.011 + 0.05);
  return onDark >= onWhite ? '#0D1F1B' : '#FFFFFF';
}

function themeVars(palette: ThemePalette): string {
  const vars = Object.entries(palette).map(([role, colour]) => `--brand-${role}:${colour}`);
  vars.push(`--brand-on-cta:${contrastInk(palette.primary, palette.secondary)}`);
  return vars.join(';');
}

/** Both theme palettes as CSS custom properties (--brand-primary, ...), for the page's root. */
export function paletteCss(palette: BrandPalette = brand.palette): string {
  return `:root{${themeVars(palette.light)}}:root[data-theme='dark']{${themeVars(palette.dark)}}`;
}

/** The logo: a label tag, tilted, with its tie hole at the pointed end, filled with the brand gradient. */
export function logoSvg(palette: ThemePalette = brand.palette.light): string {
  const { primary, secondary } = palette;
  const stroke = contrastInk(primary, secondary);
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
    '<defs><linearGradient id="sweep" gradientUnits="userSpaceOnUse" x1="3" y1="16" x2="28" y2="16">' +
    `<stop offset="0" stop-color="${primary}"/><stop offset="1" stop-color="${secondary}"/>` +
    '</linearGradient></defs>' +
    '<g transform="translate(-2.2 2.5) rotate(-38 16 16)">' +
    '<path fill="url(#sweep)" fill-rule="evenodd" d="M12.2 8H25.5A2.5 2.5 0 0 1 28 10.5V21.5A2.5 2.5 0 0 1 25.5 24H12.2a2.5 2.5 0 0 1-1.6-.58L3.9 17.92a2.5 2.5 0 0 1 0-3.84L10.6 8.58A2.5 2.5 0 0 1 12.2 8ZM10.8 13.9a2.1 2.1 0 1 0 0 4.2a2.1 2.1 0 0 0 0-4.2Z"/>' +
    `<path fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" d="M16.5 13.3h7.3M16.5 18.7h4.6"/>` +
    '</g></svg>'
  );
}

/** The logo as a data URI, usable as an image source or as the browser tab icon. */
export function logoDataUri(palette: ThemePalette = brand.palette.light): string {
  return `data:image/svg+xml,${encodeURIComponent(logoSvg(palette))}`;
}
