import { getShape } from '../shapes/registry';
import { currentPalette } from '../state/palette';
import type { Theme } from '../state/store';

/** Preview colours for a theme, taken from the brand palette. The base and text contrast so lettering reads at a glance. */
export function previewColours(theme: Theme): { background: string; plate: string; text: string; grid: string; gridMajor: string } {
  const { neutral, highlight, background } = currentPalette();
  return theme === 'light'
    ? { background, plate: neutral, text: highlight, grid: '#dadde0', gridMajor: '#c1c6ca' }
    : { background: '#171b1c', plate: '#515b5d', text: highlight, grid: '#22292a', gridMajor: '#313a3b' };
}

export type ModelPart = 'plate' | 'text';

/** The colour to show for a part: the user's pick, the shape's default, or the theme's default. */
export function partColour(theme: Theme, part: ModelPart, picked: string | null, shapeId?: string): string {
  return picked ?? (shapeId ? getShape(shapeId).defaultColours?.[part] : undefined) ?? previewColours(theme)[part];
}
