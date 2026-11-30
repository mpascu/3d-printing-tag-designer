import { clean, orient, toSvgPath, type Polygon } from '../geometry/polygon';
import { sweater } from './library/artwork';
import { circle, oval, rectangle } from './library/basic';
import { contour } from './library/contour';
import { arrow, burst, diamond, hexagon, octagon, pentagon, plus, star } from './library/geometric';
import { bone, cloud, crescent, droplet, heart, house, leaf, shield, stake, tag, tree } from './library/symbols';
import type { ShapeDefinition } from './types';

/** Every shape the app offers, in the order the picker shows them. */
const SHAPES: ShapeDefinition[] = [
  rectangle,
  circle,
  oval,
  contour,
  tag,
  stake,
  diamond,
  pentagon,
  hexagon,
  octagon,
  star,
  burst,
  plus,
  arrow,
  heart,
  shield,
  droplet,
  cloud,
  leaf,
  tree,
  house,
  bone,
  crescent,
  sweater,
];

const byId = new Map(SHAPES.map((s) => [s.id, s]));

export const listShapes = (): readonly ShapeDefinition[] => SHAPES;
export const hasShape = (id: string): boolean => byId.has(id);

export function getShape(id: string): ShapeDefinition {
  return byId.get(id) ?? rectangle;
}

export function defaultParams(id: string): Record<string, number> {
  return Object.fromEntries(getShape(id).params.map((p) => [p.key, p.default]));
}

/** The shape's outline, tidied and wound counter-clockwise. */
export function outlineOf(id: string, params: Record<string, number>): Polygon {
  return orient(clean(getShape(id).outline(params)), true);
}

const icons = new Map<string, string>();

/** SVG path data for a picker icon, drawn from the shape's own default outline. */
export function shapeIcon(id: string, box = 32): string {
  const key = `${id}:${box}`;
  let path = icons.get(key);
  if (!path) {
    path = toSvgPath(outlineOf(id, defaultParams(id)), box, 3);
    icons.set(key, path);
  }
  return path;
}
