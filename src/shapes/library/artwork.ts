import sweaterSvg from '../artwork/sweater.svg?raw';
import { artworkShape } from '../artwork';

/**
 * Shapes that come with their own artwork, each drawn in an SVG file in
 * src/shapes/artwork. See `artworkShape` for what the file may contain.
 */
export const sweater = artworkShape({
  id: 'sweater',
  name: 'Christmas sweater',
  hint: 'A knitted jumper with your name on the chest. The pattern is made in the text colour.',
  svg: sweaterSvg,
  size: { min: 60, max: 150, default: 100 },
  holeAnchors: ['top'],
  defaultHole: { enabled: true, style: 'loop' },
  defaultColours: { plate: '#c62828', text: '#ffffff' },
});
