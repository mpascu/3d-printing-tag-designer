import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { connected } from '../backend/mode';
import { STORE_KEY } from './store';

/**
 * The tour: a short walk through the app for a visitor who has not seen it
 * before. This file holds what it covers and when it is offered; the card and
 * the light it puts on the page are in `src/ui/Tour.tsx`.
 */

/** The parts of the app the tour points at, in the order a tag is designed. */
export type TourStepId = 'shape' | 'text' | 'back' | 'extras' | 'colours' | 'library' | 'ai' | 'viewer';

const STEPS: TourStepId[] = ['shape', 'text', 'back', 'extras', 'colours', 'library', 'ai', 'viewer'];
/** Saved designs and the AI creator are only there with a backend. */
const NEEDS_BACKEND: TourStepId[] = ['library', 'ai'];

export function tourSteps(withBackend = connected): TourStepId[] {
  return STEPS.filter((id) => withBackend || !NEEDS_BACKEND.includes(id));
}

/** How long reading one step takes: a title and a sentence or two. */
export const SECONDS_PER_STEP = 5;

/** How long the tour takes, as the visitor is told before it starts. */
export const tourSeconds = (steps: number): number => steps * SECONDS_PER_STEP;

/** Where it is kept that the tour has been shown, so it is offered once. */
export const TOUR_SEEN_KEY = 'tag-generator:tour:v1';

/**
 * The tour is for mouse-and-keyboard screens wide enough for the settings to
 * sit beside the preview. The width is the one the stylesheet stacks them below.
 */
export const DESKTOP_QUERY = '(min-width: 861px) and (hover: hover) and (pointer: fine)';

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Whether nobody has used the app in this browser before: the tour was never
 * shown and no design was ever stored. Without storage there is no telling,
 * and a tour on every visit would be worse than none.
 */
export function isFirstVisit(storage: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return storage !== null && storage.getItem(TOUR_SEEN_KEY) === null && storage.getItem(STORE_KEY) === null;
  } catch {
    return false;
  }
}

/**
 * Read as this file loads, which is before the app starts: starting writes the
 * first design to storage, and from then on every visitor looks like one who
 * has been here before.
 */
let unseen = isFirstVisit(browserStorage());

function remember(): void {
  unseen = false;
  try {
    browserStorage()?.setItem(TOUR_SEEN_KEY, '1');
  } catch {
    // Storage is switched off or full; the tour is not offered again in this visit at least.
  }
}

export function isDesktop(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DESKTOP_QUERY).matches;
}

/** Whether the tour should open by itself now: a first visit, on a desktop. */
export const shouldOfferTour = (): boolean => unseen && isDesktop();

/** Follows the screen, so a window dragged narrow loses the tour and its button. */
export function useDesktop(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(DESKTOP_QUERY);
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    },
    isDesktop,
    () => false,
  );
}

/** What opened the tour: the app itself, or the visitor asking for it. */
export type TourTrigger = 'first_visit' | 'help_button';

interface TourState {
  open: boolean;
  trigger: TourTrigger;
  /** The step being shown, for a part of the app that has something to open for it. */
  step: TourStepId | null;
  setStep(step: TourStepId | null): void;
  /** Opens the tour at its welcome. From then on it is not offered by itself again. */
  start(trigger?: TourTrigger): void;
  close(): void;
}

export const useTour = create<TourState>()((set) => ({
  open: false,
  trigger: 'help_button',
  step: null,
  setStep: (step) => set({ step }),
  start: (trigger = 'help_button') => {
    remember();
    set({ open: true, trigger });
  },
  close: () => set({ open: false }),
}));
