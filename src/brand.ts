import config from '../brand.config.json' with { type: 'json' };

/**
 * The product name, copy and colours live in brand.config.json at the project
 * root. Everything that shows them (page title, header, logo, stylesheet,
 * 3D preview, export metadata) reads them from here, so a rename or a new
 * palette is a one-file change.
 *
 * The palette has five roles:
 *   primary    the accent in light mode, and where the download button's gradient starts
 *   highlight  the accent in dark mode, the middle of the gradient, the default text colour of a tag
 *   secondary  where the gradient ends
 *   neutral    the default plate colour of a tag, the lines in the logo
 *   tint       a pale wash: selected items in light mode, body text in dark mode
 *   background the backdrop behind the 3D preview in light mode (dark mode keeps its own dark backdrop)
 */
export const brand = config;

/** The palette as CSS custom properties (--brand-primary, ...), for the page's root. */
export function paletteCss(): string {
  const vars = Object.entries(brand.palette)
    .map(([role, colour]) => `--brand-${role}:${colour}`)
    .join(';');
  return `:root{${vars}}`;
}

/** The logo: a label tag, tilted, with its tie hole at the pointed end, filled with the brand gradient. */
export function logoSvg(palette: typeof brand.palette = brand.palette): string {
  const { primary, highlight, secondary, neutral } = palette;
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
    '<defs><linearGradient id="sweep" gradientUnits="userSpaceOnUse" x1="3" y1="16" x2="28" y2="16">' +
    `<stop offset="0" stop-color="${primary}"/><stop offset="0.55" stop-color="${highlight}"/><stop offset="1" stop-color="${secondary}"/>` +
    '</linearGradient></defs>' +
    '<g transform="translate(-2.2 2.5) rotate(-38 16 16)">' +
    '<path fill="url(#sweep)" fill-rule="evenodd" d="M12.2 8H25.5A2.5 2.5 0 0 1 28 10.5V21.5A2.5 2.5 0 0 1 25.5 24H12.2a2.5 2.5 0 0 1-1.6-.58L3.9 17.92a2.5 2.5 0 0 1 0-3.84L10.6 8.58A2.5 2.5 0 0 1 12.2 8ZM10.8 13.9a2.1 2.1 0 1 0 0 4.2a2.1 2.1 0 0 0 0-4.2Z"/>' +
    `<path fill="none" stroke="${neutral}" stroke-width="2.2" stroke-linecap="round" d="M16.5 13.3h7.3M16.5 18.7h4.6"/>` +
    '</g></svg>'
  );
}

/** The logo as a data URI, usable as an image source or as the browser tab icon. */
export function logoDataUri(palette: typeof brand.palette = brand.palette): string {
  return `data:image/svg+xml,${encodeURIComponent(logoSvg(palette))}`;
}
