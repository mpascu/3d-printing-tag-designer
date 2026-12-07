import { create } from 'zustand';
import { brand } from '../brand';

export type Palette = typeof brand.palette;
export type PaletteRole = keyof Palette;

/**
 * The palette the app is showing right now. It starts as the one in
 * brand.config.json and only ever changes in development, when the palette
 * tool (src/dev/PaletteTool.tsx) is used to try colours out.
 */
export const usePalette = create<{ palette: Palette }>(() => ({ palette: brand.palette }));

export const currentPalette = (): Palette => usePalette.getState().palette;
