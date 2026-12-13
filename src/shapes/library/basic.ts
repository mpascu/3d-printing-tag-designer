import { circlePolygon, ellipsePolygon, roundedRect } from '../../geometry/polygon';
import type { ShapeDefinition } from '../types';

export const rectangle: ShapeDefinition = {
  id: 'rectangle',
  name: 'Rectangle',
  group: 'basic',
  params: [
    { key: 'width', label: 'Width', min: 20, max: 200, step: 1, default: 60 },
    { key: 'height', label: 'Height', min: 8, max: 80, step: 1, default: 20 },
    { key: 'cornerRadius', label: 'Corner radius', min: 0, max: 40, step: 0.5, default: 1.5 },
  ],
  outline: ({ width, height, cornerRadius }) => roundedRect(width, height, cornerRadius),
  // Text gets the whole face, minus the end taken up by the hole.
  textArea: ({ innerBounds: b, hole, holeAnchor }) => {
    let { minX, maxX, minY, maxY } = b;
    if (hole) {
      if (holeAnchor === 'right') maxX = hole.x - hole.r;
      else if (holeAnchor === 'left') minX = hole.x + hole.r;
      else if (holeAnchor === 'top') maxY = hole.y - hole.r;
      else minY = hole.y + hole.r;
    }
    return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w: maxX - minX, h: maxY - minY };
  },
  holeAnchors: ['right', 'left', 'top'],
};

export const circle: ShapeDefinition = {
  id: 'circle',
  name: 'Circle',
  group: 'basic',
  params: [{ key: 'diameter', label: 'Diameter', min: 15, max: 150, step: 1, default: 40 }],
  outline: ({ diameter }) => circlePolygon(0, 0, diameter / 2, 96),
  // Without a hole, text may use the full disc rather than a square inside it.
  textArea: ({ innerBounds: b, hole }) => (hole ? null : { cx: b.cx, cy: b.cy, w: b.w, h: b.h, round: true }),
  holeAnchors: ['top', 'left', 'right'],
};

export const oval: ShapeDefinition = {
  id: 'oval',
  name: 'Oval',
  group: 'basic',
  params: [
    { key: 'width', label: 'Width', min: 20, max: 200, step: 1, default: 60 },
    { key: 'height', label: 'Height', min: 10, max: 120, step: 1, default: 36 },
  ],
  outline: ({ width, height }) => ellipsePolygon(width / 2, height / 2, 96),
  textArea: ({ innerBounds: b, hole }) => (hole ? null : { cx: b.cx, cy: b.cy, w: b.w, h: b.h, round: true }),
  holeAnchors: ['top', 'left', 'right'],
};
