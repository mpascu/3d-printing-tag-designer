import { fitToSize, type Polygon } from '../../geometry/polygon';
import type { ShapeDefinition, ShapeParam } from '../types';

export const SIZE: ShapeParam = { key: 'size', label: 'Size', min: 15, max: 200, step: 1, default: 50 };

const DEG = Math.PI / 180;

function ngon(sides: number, startDeg: number): Polygon {
  return Array.from({ length: sides }, (_, i) => {
    const a = (startDeg + (i * 360) / sides) * DEG;
    return { x: Math.cos(a), y: Math.sin(a) };
  });
}

function starPoints(points: number, innerRatio: number): Polygon {
  return Array.from({ length: points * 2 }, (_, i) => {
    const a = (90 + (i * 180) / points) * DEG;
    const r = i % 2 === 0 ? 1 : innerRatio;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  });
}

const regular = (id: string, name: string, sides: number, startDeg: number): ShapeDefinition => ({
  id,
  name,
  group: 'geometric',
  params: [SIZE],
  outline: ({ size }) => fitToSize(ngon(sides, startDeg), size),
  holeAnchors: ['top', 'left', 'right'],
});

export const pentagon = regular('pentagon', 'Pentagon', 5, 90);
export const hexagon = regular('hexagon', 'Hexagon', 6, 0);
export const octagon = regular('octagon', 'Octagon', 8, 22.5);

export const diamond: ShapeDefinition = {
  id: 'diamond',
  name: 'Diamond',
  group: 'geometric',
  params: [
    { key: 'width', label: 'Width', min: 20, max: 200, step: 1, default: 64 },
    { key: 'height', label: 'Height', min: 15, max: 150, step: 1, default: 44 },
  ],
  outline: ({ width, height }) => [
    { x: width / 2, y: 0 },
    { x: 0, y: height / 2 },
    { x: -width / 2, y: 0 },
    { x: 0, y: -height / 2 },
  ],
  holeAnchors: ['top', 'left', 'right'],
};

export const star: ShapeDefinition = {
  id: 'star',
  name: 'Star',
  group: 'geometric',
  params: [
    { ...SIZE, default: 60 },
    { key: 'points', label: 'Points', min: 4, max: 12, step: 1, default: 5, integer: true, unit: '' },
  ],
  outline: ({ size, points }) => fitToSize(starPoints(Math.round(points), 0.46), size),
  holeAnchors: ['top', 'left', 'right'],
};

export const burst: ShapeDefinition = {
  id: 'burst',
  name: 'Burst',
  group: 'geometric',
  params: [SIZE],
  outline: ({ size }) => fitToSize(starPoints(14, 0.84), size),
  holeAnchors: ['top', 'left', 'right'],
};

export const plus: ShapeDefinition = {
  id: 'plus',
  name: 'Plus',
  group: 'geometric',
  params: [{ ...SIZE, default: 60 }],
  outline: ({ size }) => {
    const a = 0.36;
    return fitToSize(
      [
        { x: a, y: -1 },
        { x: a, y: -a },
        { x: 1, y: -a },
        { x: 1, y: a },
        { x: a, y: a },
        { x: a, y: 1 },
        { x: -a, y: 1 },
        { x: -a, y: a },
        { x: -1, y: a },
        { x: -1, y: -a },
        { x: -a, y: -a },
        { x: -a, y: -1 },
      ],
      size,
    );
  },
  holeAnchors: ['top', 'left', 'right'],
};

export const arrow: ShapeDefinition = {
  id: 'arrow',
  name: 'Arrow',
  group: 'geometric',
  params: [{ ...SIZE, default: 70 }],
  outline: ({ size }) =>
    fitToSize(
      [
        { x: -1, y: -0.34 },
        { x: 0.3, y: -0.34 },
        { x: 0.3, y: -0.66 },
        { x: 1, y: 0 },
        { x: 0.3, y: 0.66 },
        { x: 0.3, y: 0.34 },
        { x: -1, y: 0.34 },
      ],
      size,
    ),
  holeAnchors: ['left', 'right', 'top'],
};
