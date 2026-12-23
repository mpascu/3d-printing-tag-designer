import extruderSvg from '../artwork/extruder.svg?raw';
import sweaterSvg from '../artwork/sweater.svg?raw';
import { artworkShape } from '../artwork';
import type { LibraryShapeRecord } from '../libraryCache';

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

/**
 * The shape a new design starts with. It is a copy of one in the published
 * library, under the same id, so it is there before the library has loaded and
 * in builds that have none. As a library shape it takes its artwork along when
 * a design is saved, so the backend does not have to know it.
 */
export const extruder: LibraryShapeRecord = {
  id: 'cf22a0c1-de64-444b-b689-04d44762ca85',
  name: '3d printing extruder',
  hint: null,
  category: 'objects',
  svg: extruderSvg,
  size: { min: 40, max: 160, default: 90 },
  holeAnchors: ['top'],
  defaultHole: { enabled: true, style: 'loop' },
  defaultColours: null,
  position: 0,
};
