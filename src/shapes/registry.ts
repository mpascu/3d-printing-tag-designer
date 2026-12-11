import { clean, orient, toSvgPath, type Polygon } from '../geometry/polygon';
import { artworkId, artworkShape, checkArtwork, type ArtworkRecord } from './artwork';
import { forgetArtwork, storedArtworks } from './custom';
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

/**
 * Custom shapes: made while the app is running from artwork that came from
 * outside it (a design file, and later a generated or shared drawing). Their
 * ids start with "art:", which no built-in id does.
 */
const CUSTOM_PREFIX = 'art:';

interface CustomShape {
  record: ArtworkRecord;
  def: ShapeDefinition;
  /** Set once the drawing has been read and found usable. */
  checked: boolean;
}

const custom = new Map<string, CustomShape>();
const listeners = new Set<() => void>();
let customVersion = 0;

export const isCustomShapeId = (id: string): boolean => id.startsWith(CUSTOM_PREFIX);
export const customShapeId = (artwork: string): string => `${CUSTOM_PREFIX}${artwork}`;

/** The shape a piece of artwork makes, without adding it to the registry. */
export function customShape(record: ArtworkRecord): ShapeDefinition {
  return artworkShape({ id: customShapeId(record.id), name: record.name, svg: record.svg, size: record.size, holeAnchors: record.holeAnchors, group: 'custom' });
}

function customChanged(id: string) {
  for (const key of icons.keys()) if (key.startsWith(`${id}:`)) icons.delete(key);
  customVersion++;
  listeners.forEach((listener) => listener());
}

/**
 * A custom shape that is safe to use. Its drawing is checked the first time
 * it is asked for, not when it is added, so artwork kept from an earlier visit
 * costs nothing until it is used. Artwork that fails the check is dropped.
 */
function usable(id: string): CustomShape | undefined {
  const entry = custom.get(id);
  if (!entry || entry.checked) return entry;
  let ok = checkArtwork(entry.record.svg).ok;
  if (ok) {
    try {
      // Read now, while the check still holds the drawing, so it is only read once.
      entry.def.outline(Object.fromEntries(entry.def.params.map((p) => [p.key, p.default])));
    } catch {
      ok = false;
    }
  }
  if (ok) {
    entry.checked = true;
    return entry;
  }
  custom.delete(id);
  forgetArtwork(entry.record.id);
  return undefined;
}

/**
 * Adds a custom shape and returns its id. If different artwork is already
 * registered under the same id, the new one is filed under a name taken from
 * its own drawing instead, so one design file cannot replace another's shape.
 */
export function registerArtwork(record: ArtworkRecord): string {
  const taken = custom.get(customShapeId(record.id));
  const filed = taken && taken.record.svg !== record.svg ? { ...record, id: artworkId(record.svg) } : record;
  const def = customShape(filed);
  custom.set(def.id, { record: filed, def, checked: false });
  customChanged(def.id);
  return def.id;
}

export function unregisterArtwork(id: string): void {
  if (custom.delete(id)) customChanged(id);
}

/** The custom shapes that can be used, oldest first. */
export const listCustomShapes = (): ShapeDefinition[] => [...custom.keys()].flatMap((id) => usable(id)?.def ?? []);

/** The artwork a custom shape was made from. */
export const artworkOf = (id: string): ArtworkRecord | undefined => usable(id)?.record;

/** For views that list custom shapes: `listener` runs whenever one is added or removed. */
export function subscribeCustomShapes(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const customShapesVersion = (): number => customVersion;

export const listShapes = (): readonly ShapeDefinition[] => SHAPES;
export const hasShape = (id: string): boolean => byId.has(id) || usable(id) !== undefined;

export function getShape(id: string): ShapeDefinition {
  return byId.get(id) ?? usable(id)?.def ?? rectangle;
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

// Artwork kept in this browser from an earlier visit. This runs before the saved design is restored.
for (const record of storedArtworks()) registerArtwork(record);
