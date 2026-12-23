import { describe, expect, it } from 'vitest';
import en from '../src/i18n/locales/en.json';
import { STORE_KEY } from '../src/state/store';
import { isFirstVisit, SECONDS_PER_STEP, TOUR_SEEN_KEY, tourSeconds, tourSteps, useTour } from '../src/state/tour';
import { centreCard, clip, inflate, placeCard, union } from '../src/ui/tourLayout';

const storageWith = (items: Record<string, string>) => ({ getItem: (key: string) => items[key] ?? null });

describe('what the tour covers', () => {
  it('follows the order a tag is designed in, and ends in the preview', () => {
    expect(tourSteps(true)).toEqual(['shape', 'text', 'back', 'extras', 'colours', 'library', 'ai', 'viewer']);
  });
  it('leaves out what a build with no backend does not have', () => {
    expect(tourSteps(false)).toEqual(['shape', 'text', 'back', 'extras', 'colours', 'viewer']);
  });
  it('has words for every step', () => {
    expect(Object.keys(en.tour.steps).sort()).toEqual([...tourSteps(true)].sort());
  });
  it('tells the visitor a time that grows with the number of steps', () => {
    expect(tourSeconds(tourSteps(true).length)).toBe(8 * SECONDS_PER_STEP);
    expect(tourSeconds(tourSteps(false).length)).toBe(6 * SECONDS_PER_STEP);
  });
});

describe('when the tour is offered', () => {
  it('is offered to a browser that has never held a design nor seen the tour', () => {
    expect(isFirstVisit(storageWith({}))).toBe(true);
    expect(isFirstVisit(storageWith({ 'tag-generator:lang': 'de' }))).toBe(true);
  });
  it('is not offered again once it has been shown', () => {
    expect(isFirstVisit(storageWith({ [TOUR_SEEN_KEY]: '1' }))).toBe(false);
  });
  it('is not offered to someone who used the app before there was a tour', () => {
    expect(isFirstVisit(storageWith({ [STORE_KEY]: '{}' }))).toBe(false);
  });
  it('is not offered when the browser keeps nothing, or it would come back on every visit', () => {
    expect(isFirstVisit(null)).toBe(false);
    expect(
      isFirstVisit({
        getItem: () => {
          throw new Error('storage is switched off');
        },
      }),
    ).toBe(false);
  });
  it('opens and closes', () => {
    expect(useTour.getState().open).toBe(false);
    useTour.getState().start();
    expect(useTour.getState().open).toBe(true);
    useTour.getState().close();
    expect(useTour.getState().open).toBe(false);
  });
});

describe('where the light falls', () => {
  it('takes in every piece of a part', () => {
    expect(union([])).toBeNull();
    expect(
      union([
        { left: 20, top: 100, width: 300, height: 40 },
        { left: 20, top: 160, width: 320, height: 60 },
      ]),
    ).toEqual({ left: 20, top: 100, width: 320, height: 120 });
  });
  it('leaves out what has scrolled out of sight', () => {
    const column = { left: 0, top: 80, width: 380, height: 600 };
    expect(clip({ left: 0, top: 500, width: 380, height: 900 }, column)).toEqual({ left: 0, top: 500, width: 380, height: 180 });
    expect(clip({ left: 0, top: 700, width: 380, height: 200 }, column)).toBeNull();
  });
  it('reaches past a part, or stays inside it', () => {
    expect(inflate({ left: 10, top: 10, width: 100, height: 50 }, 6)).toEqual({ left: 4, top: 4, width: 112, height: 62 });
    expect(inflate({ left: 10, top: 10, width: 100, height: 50 }, -6)).toEqual({ left: 16, top: 16, width: 88, height: 38 });
    expect(inflate({ left: 0, top: 0, width: 8, height: 8 }, -6)).toMatchObject({ width: 0, height: 0 });
  });
});

describe('where the card goes', () => {
  const viewport = { width: 1440, height: 900 };
  const card = { width: 340, height: 190 };

  it('sits on the side asked for, level with the top of a taller part', () => {
    const place = placeCard({ left: 6, top: 82, width: 368, height: 600 }, card, viewport, 'right');
    expect(place).toMatchObject({ side: 'right', left: 388, top: 82 });
    // The pointer stays on the card's own edge.
    expect(place.arrow).toBeGreaterThan(0);
    expect(place.arrow).toBeLessThan(card.height);
  });
  it('is centred on a part smaller than itself, with the pointer at the part', () => {
    const target = { left: 388, top: 83, width: 167, height: 50 };
    const place = placeCard(target, card, viewport, 'bottom');
    expect(place.side).toBe('bottom');
    expect(place.top).toBe(147);
    expect(place.left + card.width / 2).toBeCloseTo(target.left + target.width / 2);
    expect(place.left + place.arrow).toBeCloseTo(target.left + target.width / 2);
  });
  it('takes the opposite side when the one asked for has no room', () => {
    expect(placeCard({ left: 1000, top: 300, width: 400, height: 100 }, card, viewport, 'right').side).toBe('left');
    expect(placeCard({ left: 400, top: 830, width: 280, height: 54 }, card, viewport, 'bottom').side).toBe('top');
  });
  it('turns the corner when neither side along one line has room', () => {
    expect(placeCard({ left: 100, top: 300, width: 1300, height: 100 }, card, viewport, 'right').side).toBe('bottom');
  });
  it('never leaves the screen', () => {
    for (const side of ['right', 'left', 'bottom', 'top'] as const) {
      for (const target of [
        { left: 0, top: 0, width: 40, height: 40 },
        { left: 1400, top: 860, width: 40, height: 40 },
        { left: 0, top: 860, width: 1440, height: 40 },
        { left: 4, top: 4, width: 1432, height: 892 },
      ]) {
        const place = placeCard(target, card, viewport, side);
        expect(place.left).toBeGreaterThanOrEqual(12);
        expect(place.top).toBeGreaterThanOrEqual(12);
        expect(place.left + card.width).toBeLessThanOrEqual(viewport.width - 12);
        expect(place.top + card.height).toBeLessThanOrEqual(viewport.height - 12);
      }
    }
  });
  it('goes over a part that fills the screen, with no pointer', () => {
    expect(placeCard({ left: 4, top: 4, width: 1432, height: 892 }, card, viewport, 'left')).toMatchObject({ side: null, arrow: 0 });
  });
  it('puts the welcome in the middle', () => {
    expect(centreCard({ width: 440, height: 260 }, viewport)).toEqual({ left: 500, top: 320, side: null, arrow: 0 });
  });
});
