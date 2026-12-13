import { contrastInk } from '../brand';
import { getShape } from '../shapes/registry';
import { currentPalette } from '../state/palette';
import type { Theme } from '../state/store';

/** Linearly mixes two #rrggbb colours, with ratio = 0 returning a and 1 returning b. */
function mixHex(a: string, b: string, ratio: number): string {
  const na = parseInt(a.slice(1), 16);
  const nb = parseInt(b.slice(1), 16);
  const mix = (shift: number) => {
    const ca = (na >> shift) & 255;
    const cb = (nb >> shift) & 255;
    return Math.round(ca + (cb - ca) * ratio)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${mix(16)}${mix(8)}${mix(0)}`;
}

/** Preview colours for a theme, taken from that theme's brand palette. */
export function previewColours(theme: Theme): { background: string; plate: string; text: string; grid: string; gridMajor: string } {
  const { primary, background } = currentPalette()[theme];
  const gridInk = contrastInk(background);
  return {
    background,
    plate: primary,
    text: contrastInk(primary),
    grid: mixHex(background, gridInk, 0.08),
    gridMajor: mixHex(background, gridInk, 0.18),
  };
}

export type ModelPart = 'plate' | 'text';

/** The colour to show for a part: the user's pick, the shape's default, or the theme's default. */
export function partColour(theme: Theme, part: ModelPart, picked: string | null, shapeId?: string): string {
  return picked ?? (shapeId ? getShape(shapeId).defaultColours?.[part] : undefined) ?? previewColours(theme)[part];
}
