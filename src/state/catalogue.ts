import { create } from 'zustand';
import { BUILT_IN_PRESETS, type Preset } from '../model/presets';

/**
 * What a tag can be made for and what styles there are. It starts with the
 * presets the app has built in; a connected build asks its server for the
 * current ones, once, and goes on with these when it cannot be reached.
 */
interface CatalogueState {
  presets: Preset[];
  styles: { slug: string; name: string }[];
  showLikes: boolean;
}

export const useCatalogue = create<CatalogueState>()(() => ({ presets: BUILT_IN_PRESETS, styles: [], showLikes: false }));

let asked = false;
export function loadCatalogue(): void {
  // Written out here, so that a build without a backend leaves the rest out.
  if (!import.meta.env.VITE_API_URL || asked) return;
  asked = true;
  void import('../backend/client')
    .then(({ getCatalogue }) => getCatalogue())
    .then((catalogue) => useCatalogue.setState(catalogue))
    .catch(() => {
      // Asked again on the next page that needs it.
      asked = false;
    });
}

export const presetOf = (slug: string | null): Preset | undefined => (slug === null ? undefined : useCatalogue.getState().presets.find((preset) => preset.slug === slug));
