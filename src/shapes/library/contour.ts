import { hugOutline } from '../../geometry/boolean';
import { findLoopCentre } from '../../geometry/fit';
import { bounds, circlePolygon, type Polygon } from '../../geometry/polygon';
import type { ShapeDefinition } from '../types';

const box = (x0: number, y0: number, x1: number, y1: number): Polygon => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

// Three stand-in "letters" (tall, short, hanging) for the icon and the empty state.
const SAMPLE_INK = [box(-10, -3, -5, 7), box(-2.5, -3, 2.5, 3), box(5, -7, 10, 3)];

/**
 * A plate cut around the text itself: the outline follows the lettering at a
 * set distance and everything inside it is solid.
 */
export const contour: ShapeDefinition = {
  id: 'contour',
  name: 'Text outline',
  group: 'basic',
  hint: 'The tag is cut around your text. Its size follows the text size.',
  params: [
    { key: 'margin', label: 'Outline width', min: 1, max: 10, step: 0.5, default: 3 },
    { key: 'smoothing', label: 'Smoothing', min: 0, max: 10, step: 0.5, default: 2 },
  ],
  outline: ({ margin, smoothing }) => {
    const outline = hugOutline(SAMPLE_INK, margin, smoothing) ?? box(-12, -9, 12, 9);
    const b = bounds(outline);
    return outline.map((p) => ({ x: p.x - b.cx, y: p.y - b.cy }));
  },
  wrap: ({ params, ink, borderWidth, hole }) => {
    const distance = params.margin + borderWidth;
    // The loop sits just outside the outline and overlaps it enough to hold.
    const centre = hole ? findLoopCentre(ink, hole.anchor, hole.r + distance + 0.5) : null;
    const loop = hole && centre ? [circlePolygon(centre.x, centre.y, hole.r + hole.rim, 48)] : [];
    const outline = hugOutline(ink, distance, params.smoothing, loop);
    return outline ? { outline, hole: centre } : null;
  },
  holeAnchors: ['left', 'right', 'top'],
};
