import { brand } from '../brand';
import { getShape } from '../shapes/registry';
import type { Theme } from '../state/store';

const { neutral, highlight, background } = brand.palette;

/** Preview colours per theme, taken from the brand palette. The base and text contrast so lettering reads at a glance. */
export const PALETTE: Record<Theme, { background: string; plate: string; text: string; grid: string; gridMajor: string }> = {
  light: { background, plate: neutral, text: highlight, grid: '#dadde0', gridMajor: '#c1c6ca' },
  dark: { background: '#171b1c', plate: '#515b5d', text: highlight, grid: '#22292a', gridMajor: '#313a3b' },
};

export type ModelPart = 'plate' | 'text';

/** The colour to show for a part: the user's pick, the shape's default, or the theme's default. */
export function partColour(theme: Theme, part: ModelPart, picked: string | null, shapeId?: string): string {
  return picked ?? (shapeId ? getShape(shapeId).defaultColours?.[part] : undefined) ?? PALETTE[theme][part];
}
