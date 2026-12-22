export type FontStyle = 'sans' | 'serif' | 'mono' | 'display' | 'script' | 'hand' | 'themed';

/** Picker groups, in the order they are listed. */
export const FONT_STYLES: { style: FontStyle; label: string }[] = [
  { style: 'sans', label: 'Sans-serif' },
  { style: 'serif', label: 'Serif' },
  { style: 'display', label: 'Bold display' },
  { style: 'script', label: 'Script' },
  { style: 'hand', label: 'Handwritten' },
  { style: 'themed', label: 'Stencil, typewriter and themed' },
  { style: 'mono', label: 'Monospace' },
];

export interface FontEntry {
  /** Also the file name in public/fonts (without .json). */
  id: string;
  name: string;
  style: FontStyle;
  /** Set when the font can draw Russian and Ukrainian. Most of the fonts are Latin only. */
  cyrillic?: true;
}

/**
 * Fonts offered in the picker. Each needs a matching typeface file in
 * public/fonts; add new ones to scripts/fetch-fonts.mjs and run `npm run fonts`.
 * `cyrillic` marks the ones that also draw Russian and Ukrainian (see
 * scripts/add-cyrillic.mjs); a test checks the marks against the files.
 */
export const FONTS: FontEntry[] = [
  { id: 'poppins', name: 'Poppins', style: 'sans' },
  { id: 'open-sans', name: 'Open Sans', style: 'sans', cyrillic: true },
  { id: 'roboto', name: 'Roboto', style: 'sans', cyrillic: true },
  { id: 'montserrat', name: 'Montserrat', style: 'sans', cyrillic: true },
  { id: 'lato', name: 'Lato', style: 'sans' },
  { id: 'raleway', name: 'Raleway', style: 'sans', cyrillic: true },
  { id: 'nunito', name: 'Nunito', style: 'sans', cyrillic: true },
  { id: 'oswald', name: 'Oswald', style: 'sans', cyrillic: true },
  { id: 'helvetiker', name: 'Helvetiker', style: 'sans' },
  { id: 'helvetiker-bold', name: 'Helvetiker Bold', style: 'sans' },
  { id: 'droid-sans', name: 'Droid Sans', style: 'sans', cyrillic: true },
  { id: 'optimer', name: 'Optimer', style: 'sans' },
  { id: 'playfair-display', name: 'Playfair Display', style: 'serif', cyrillic: true },
  { id: 'merriweather', name: 'Merriweather', style: 'serif', cyrillic: true },
  { id: 'lora', name: 'Lora', style: 'serif', cyrillic: true },
  { id: 'droid-serif', name: 'Droid Serif', style: 'serif', cyrillic: true },
  { id: 'gentilis', name: 'Gentilis', style: 'serif' },
  { id: 'cinzel', name: 'Cinzel', style: 'serif' },
  { id: 'abril-fatface', name: 'Abril Fatface', style: 'serif' },
  { id: 'bebas-neue', name: 'Bebas Neue', style: 'display' },
  { id: 'anton', name: 'Anton', style: 'display' },
  { id: 'alfa-slab-one', name: 'Alfa Slab One', style: 'display' },
  { id: 'righteous', name: 'Righteous', style: 'display' },
  { id: 'fredoka-one', name: 'Fredoka One', style: 'display' },
  { id: 'comfortaa', name: 'Comfortaa', style: 'display', cyrillic: true },
  { id: 'bungee', name: 'Bungee', style: 'display' },
  { id: 'bangers', name: 'Bangers', style: 'display' },
  { id: 'luckiest-guy', name: 'Luckiest Guy', style: 'display' },
  { id: 'pacifico', name: 'Pacifico', style: 'script', cyrillic: true },
  { id: 'lobster', name: 'Lobster', style: 'script', cyrillic: true },
  { id: 'kaushan-script', name: 'Kaushan Script', style: 'script' },
  { id: 'yellowtail', name: 'Yellowtail', style: 'script' },
  { id: 'dancing-script', name: 'Dancing Script', style: 'script' },
  { id: 'great-vibes', name: 'Great Vibes', style: 'script' },
  { id: 'permanent-marker', name: 'Permanent Marker', style: 'hand' },
  { id: 'caveat', name: 'Caveat', style: 'hand', cyrillic: true },
  { id: 'indie-flower', name: 'Indie Flower', style: 'hand' },
  { id: 'shadows-into-light', name: 'Shadows Into Light', style: 'hand' },
  { id: 'amatic-sc', name: 'Amatic SC', style: 'hand', cyrillic: true },
  { id: 'black-ops-one', name: 'Black Ops One', style: 'themed' },
  { id: 'stardos-stencil', name: 'Stardos Stencil', style: 'themed' },
  { id: 'special-elite', name: 'Special Elite', style: 'themed' },
  { id: 'orbitron', name: 'Orbitron', style: 'themed' },
  { id: 'creepster', name: 'Creepster', style: 'themed' },
  { id: 'source-code-pro', name: 'Source Code Pro', style: 'mono', cyrillic: true },
];

export const FONT_IDS = FONTS.map((f) => f.id);
