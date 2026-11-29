import type { Theme } from '../state/store';

/** Preview colours per theme. The plate and text contrast so lettering reads at a glance. */
export const PALETTE: Record<Theme, { background: string; plate: string; text: string; grid: string; gridMajor: string }> = {
  light: { background: '#e9ecee', plate: '#333b41', text: '#f26a1b', grid: '#d6dbde', gridMajor: '#bcc4c9' },
  dark: { background: '#14181b', plate: '#4a555d', text: '#ff7d33', grid: '#20272c', gridMajor: '#2f3940' },
};

export type ModelPart = 'plate' | 'text';

/** The colour to show for a part: the user's pick, or the theme's default. */
export function partColour(theme: Theme, part: ModelPart, picked: string | null): string {
  return picked ?? PALETTE[theme][part];
}
