import { create } from 'zustand';
import { brand, type BrandPalette, type PaletteRole, type ThemePalette } from '../brand';

export type Palette = BrandPalette;
export type { PaletteRole, ThemePalette };

/**
 * The palette the app is showing right now. It starts as the one in
 * brand.config.json and only ever changes in development, when the palette
 * tool (src/dev/PaletteTool.tsx) is used to try colours out.
 */
export const usePalette = create<{ palette: Palette }>(() => ({ palette: brand.palette }));

export const currentPalette = (): Palette => usePalette.getState().palette;
