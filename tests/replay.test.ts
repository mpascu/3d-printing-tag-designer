import { describe, expect, it } from 'vitest';
import { REPLAY, shownInReplay } from '../src/replay';

/** A stand-in for a field on the page: what it is, and whether it is somewhere marked to be shown. */
const field = (type: string, marked: boolean) => ({ type, closest: (selector: string) => (marked && selector === '[data-replay="show"]' ? {} : null) }) as unknown as HTMLInputElement;
const recorded = (text: string, element?: HTMLElement) => REPLAY.maskInputFn!(text, element);

describe('what a session replay shows', () => {
  it('is what is written where a tag is designed', () => {
    expect(recorded('Luna', field('text', true))).toBe('Luna');
    expect(recorded('Salt, Pepper', field('textarea', true))).toBe('Salt, Pepper');
  });
  it('is not what is written anywhere else', () => {
    expect(recorded('mia.prints', field('text', false))).toBe('**********');
    expect(recorded('unknown')).toBe('*******');
  });
  it('is every choice: sliders, numbers, colours and lists', () => {
    for (const type of ['range', 'number', 'color', 'select-one']) expect(shownInReplay(field(type, false)), type).toBe(true);
  });
  it('is never a password or an email address, wherever it is', () => {
    for (const type of ['password', 'email']) expect(recorded('secret', field(type, true)), type).toBe('******');
  });
  it('includes the 3D preview', () => {
    expect(REPLAY.captureCanvas?.recordCanvas).toBe(true);
  });
});
