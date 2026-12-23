import { create } from 'zustand';
import type { Side } from '../viewer/Viewer';

/**
 * Which side of the tag the preview shows. Kept apart from the design: it is
 * about looking, so it is neither saved nor part of what gets made.
 */
export const useView = create<{ side: Side; show(side: Side): void }>()((set) => ({
  side: 'front',
  show: (side) => set({ side }),
}));
