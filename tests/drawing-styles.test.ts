import { describe, expect, it } from 'vitest';
import type { GeneratedArtwork } from '../src/backend/client';
import { registerDrawing, useDrawingStyles } from '../src/state/drawings';

const drawing = (id: string, tags: string[], kept = false): GeneratedArtwork => ({
  id,
  name: id,
  prompt: id,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><path d="M30 4 L56 36 H${tags.length + 4} Z" fill="none" stroke="#000" stroke-width="2"/></svg>`,
  size: { min: 40, max: 160, default: 80 },
  holeAnchors: ['top'],
  kept,
  createdAt: '2026-12-30T00:00:00.000Z',
  threadId: id,
  parentId: null,
  style: 'line',
  textRoom: false,
  tags,
  fromPhoto: false,
});

/** Publishing a tag starts with the styles its shape was drawn in, so they are found by the shape. */
describe('the styles a drawing was made in', () => {
  const stylesOf = (shapeId: string) => useDrawingStyles.getState().byShape[shapeId];
  it('are known by its shape, whether or not it was saved', () => {
    const cat = registerDrawing(drawing('cat', ['cute', 'cartoon']));
    const fox = registerDrawing(drawing('fox', ['geometric'], true));
    expect(stylesOf(cat)).toEqual(['cute', 'cartoon']);
    expect(stylesOf(fox)).toEqual(['geometric']);
    expect(stylesOf('star')).toBeUndefined();
  });
  it('stay when the drawing is saved later', () => {
    expect(stylesOf(registerDrawing(drawing('cat', ['cute', 'cartoon'], true)))).toEqual(['cute', 'cartoon']);
  });
});
