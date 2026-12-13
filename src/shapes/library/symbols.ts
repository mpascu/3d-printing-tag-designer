import { boxField, circleField, intersect, outlineFromField, subtract, union, type Field } from '../../geometry/field';
import { fitToSize, type Polygon, type Pt } from '../../geometry/polygon';
import type { ShapeDefinition } from '../types';
import { SIZE } from './geometric';

const DEG = Math.PI / 180;

/** Points along a circular arc from angle a0 to a1 (degrees), inclusive. */
function arc(cx: number, cy: number, r: number, a0: number, a1: number, steps = 32): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = (a0 + ((a1 - a0) * i) / steps) * DEG;
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
  });
}

/** Points along a cubic Bézier, excluding the start point. */
function cubic(p0: Pt, c1: Pt, c2: Pt, p1: Pt, steps = 20): Pt[] {
  return Array.from({ length: steps }, (_, i) => {
    const t = (i + 1) / steps;
    const u = 1 - t;
    return {
      x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x,
      y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y,
    };
  });
}

/** Field-based outlines are traced once at unit size and reused. */
function traced(field: Field, box: { minX: number; maxX: number; minY: number; maxY: number }): () => Polygon {
  let cache: Polygon | null = null;
  return () => (cache ??= outlineFromField(field, box, 192) ?? []);
}

const sized = (
  id: string,
  name: string,
  unit: () => Polygon,
  extra: Partial<ShapeDefinition> & Pick<ShapeDefinition, 'holeAnchors'>,
  defaultSize = 50,
): ShapeDefinition => ({
  id,
  name,
  group: 'symbols',
  params: [{ ...SIZE, default: defaultSize }],
  outline: ({ size }) => fitToSize(unit(), size),
  ...extra,
});

// ── Heart: the classic parametric heart curve ──
const heartUnit = (): Polygon =>
  Array.from({ length: 120 }, (_, i) => {
    const t = (i / 120) * Math.PI * 2;
    return {
      x: 16 * Math.sin(t) ** 3,
      y: 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t),
    };
  });
export const heart = sized('heart', 'Heart', heartUnit, { holeAnchors: ['top', 'left', 'right'] });

// ── Shield: flat top, straight shoulders, curving to a point ──
const shieldUnit = (): Polygon => {
  const right = { x: 0.82, y: 0.2 };
  const tip = { x: 0, y: -1 };
  const left = { x: -0.82, y: 0.2 };
  return [
    { x: -0.82, y: 1 },
    { x: 0.82, y: 1 },
    right,
    ...cubic(right, { x: 0.82, y: -0.42 }, { x: 0.36, y: -0.8 }, tip),
    ...cubic(tip, { x: -0.36, y: -0.8 }, { x: -0.82, y: -0.42 }, left),
  ];
};
export const shield = sized('shield', 'Shield', shieldUnit, { holeAnchors: ['top', 'left', 'right'] });

// ── Tag: a luggage tag with clipped corners at the hole end ──
const tagUnit = (): Polygon => [
  { x: -0.66, y: -0.56 },
  { x: 1, y: -0.56 },
  { x: 1, y: 0.56 },
  { x: -0.66, y: 0.56 },
  { x: -1, y: 0.24 },
  { x: -1, y: -0.24 },
];
export const tag = sized('tag', 'Tag', tagUnit, { holeAnchors: ['left', 'right', 'top'] }, 60);

// ── Droplet: a circle with tangent lines meeting at a point above it ──
const dropletUnit = (): Polygon => {
  const r = 0.75;
  const apexY = 1.45;
  const spread = Math.acos(r / apexY) / DEG;
  return [{ x: 0, y: apexY }, ...arc(0, 0, r, 90 + spread, 450 - spread, 64)];
};
export const droplet = sized('droplet', 'Droplet', dropletUnit, { holeAnchors: ['top', 'left', 'right'] });

// ── House: a box with an overhanging roof ──
const houseUnit = (): Polygon => [
  { x: -0.74, y: -0.85 },
  { x: 0.74, y: -0.85 },
  { x: 0.74, y: 0.08 },
  { x: 1, y: 0.08 },
  { x: 0, y: 0.95 },
  { x: -1, y: 0.08 },
  { x: -0.74, y: 0.08 },
];
export const house = sized('house', 'House', houseUnit, { holeAnchors: ['top', 'left', 'right'] });

// ── Leaf: two arcs meeting at pointed ends ──
const leafUnit = (): Polygon => [...arc(0, -0.75, 1.25, 36.87, 143.13, 40).slice(0, -1), ...arc(0, 0.75, 1.25, 216.87, 323.13, 40).slice(0, -1)];
export const leaf = sized('leaf', 'Leaf', leafUnit, { holeAnchors: ['left', 'right', 'top'] }, 60);

// ── Tree: three tiers of branches on a short trunk ──
const treeUnit = (): Polygon => {
  const half: Pt[] = [
    { x: 0.15, y: -1 },
    { x: 0.15, y: -0.68 },
    { x: 0.78, y: -0.68 },
    { x: 0.34, y: -0.16 },
    { x: 0.6, y: -0.16 },
    { x: 0.24, y: 0.34 },
    { x: 0.44, y: 0.34 },
  ];
  return [...half, { x: 0, y: 1 }, ...half.map((p) => ({ x: -p.x, y: p.y })).reverse()];
};
export const tree = sized('tree', 'Tree', treeUnit, { holeAnchors: ['top', 'left', 'right'] }, 60);

// ── Cloud: overlapping circles on a flat base ──
const cloudUnit = traced(
  intersect(
    union(
      circleField(-0.68, -0.15, 0.22),
      circleField(-0.42, 0.0, 0.34),
      circleField(-0.06, 0.2, 0.42),
      circleField(0.36, 0.06, 0.36),
      circleField(0.64, -0.12, 0.25),
      boxField(-0.02, -0.2, 0.66, 0.17),
    ),
    (_x, y) => -0.37 - y,
  ),
  { minX: -1, maxX: 1, minY: -0.5, maxY: 0.7 },
);
export const cloud = sized('cloud', 'Cloud', cloudUnit, { holeAnchors: ['top', 'left', 'right'] }, 60);

// ── Bone: a bar with two knobs at each end ──
const boneUnit = traced(
  union(
    boxField(0, 0, 0.64, 0.18),
    circleField(-0.68, 0.2, 0.24),
    circleField(-0.68, -0.2, 0.24),
    circleField(0.68, 0.2, 0.24),
    circleField(0.68, -0.2, 0.24),
  ),
  { minX: -1, maxX: 1, minY: -0.5, maxY: 0.5 },
);
export const bone = sized('bone', 'Bone', boneUnit, { holeAnchors: ['left', 'right', 'top'] }, 70);

// ── Crescent: a disc with an offset disc removed ──
const crescentUnit = traced(subtract(circleField(0, 0, 1), circleField(0.52, 0, 0.88)), { minX: -1.05, maxX: 1.05, minY: -1.05, maxY: 1.05 });
export const crescent = sized('crescent', 'Crescent', crescentUnit, { holeAnchors: ['left', 'top', 'bottom'] }, 60);

// ── Stake: a plant marker with a point to push into soil ──
export const stake: ShapeDefinition = {
  id: 'stake',
  name: 'Stake',
  group: 'symbols',
  params: [
    { key: 'length', label: 'Length', min: 60, max: 200, step: 1, default: 150 },
    { key: 'width', label: 'Width', min: 8, max: 40, step: 1, default: 16 },
  ],
  outline: ({ length, width }) => {
    const tip = Math.min(width * 1.2, length * 0.3);
    return [
      { x: -length / 2, y: -width / 2 },
      { x: length / 2 - tip, y: -width / 2 },
      { x: length / 2, y: 0 },
      { x: length / 2 - tip, y: width / 2 },
      { x: -length / 2, y: width / 2 },
    ];
  },
  // Text stays on the end that remains above ground.
  textArea: ({ innerBounds: b }) => ({ cx: b.minX + b.w * 0.3, cy: b.cy, w: b.w * 0.6, h: b.h }),
  holeAnchors: [],
};
