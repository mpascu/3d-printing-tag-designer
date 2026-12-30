import { clean, orient, toSvgPath, type Polygon } from '../geometry/polygon';
import { artworkId, artworkShape, checkArtwork, type ArtworkRecord } from './artwork';
import { forgetArtwork, isStoredUnlisted, storedArtworks } from './custom';
import { extruder, sweater } from './library/artwork';
import { readCachedLibrary, writeCachedLibrary, type LibraryCategory, type LibraryShapeRecord } from './libraryCache';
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
  /** Whether this shape appears in the "My shapes" picker tab. */
  listed: boolean;
}

const custom = new Map<string, CustomShape>();
interface LibraryEntry {
  record: LibraryShapeRecord;
  artwork: ArtworkRecord;
  def: ShapeDefinition;
  checked: boolean;
}
const library = new Map<string, LibraryEntry>();
let publishedLibraryIds: string[] = [];
const listeners = new Set<() => void>();
let customVersion = 0;

export const isCustomShapeId = (id: string): boolean => id.startsWith(CUSTOM_PREFIX);
export const customShapeId = (artwork: string): string => `${CUSTOM_PREFIX}${artwork}`;
export const libraryShapeId = (id: string): string => `${CUSTOM_PREFIX}lib-${id}`;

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
 * Pass `{ listed: false }` to keep the shape usable without listing it in "My shapes".
 */
export function registerArtwork(record: ArtworkRecord, options?: { listed?: boolean }): string {
  const listed = options?.listed ?? true;
  const taken = custom.get(customShapeId(record.id));
  if (taken && taken.record.svg === record.svg) {
    if (taken.listed !== listed) {
      taken.listed = listed;
      customChanged(taken.def.id);
    }
    return taken.def.id;
  }
  const filed = taken ? { ...record, id: artworkId(record.svg) } : record;
  const def = customShape(filed);
  custom.set(def.id, { record: filed, def, checked: false, listed });
  // The picker does not show an unlisted one, and pictures register theirs while the page is being drawn.
  if (listed || taken) customChanged(def.id);
  return def.id;
}

export function unregisterArtwork(id: string): void {
  const listed = custom.get(id)?.listed;
  if (custom.delete(id) && listed) customChanged(id);
}

function usableLibrary(id: string): LibraryEntry | undefined {
  const entry = library.get(id);
  if (!entry || entry.checked) return entry;
  let ok = checkArtwork(entry.record.svg).ok;
  if (ok) {
    try {
      entry.def.outline(Object.fromEntries(entry.def.params.map((p) => [p.key, p.default])));
    } catch {
      ok = false;
    }
  }
  if (ok) {
    entry.checked = true;
    return entry;
  }
  library.delete(id);
  return undefined;
}

function loadLibraryRecords(records: LibraryShapeRecord[], persistCache: boolean): void {
  const ordered: string[] = [];
  for (const r of records) {
    const id = libraryShapeId(r.id);
    const artwork: ArtworkRecord = { id: `lib-${r.id}`, svg: r.svg, name: r.name, size: r.size, holeAnchors: r.holeAnchors };
    const def = artworkShape({
      id,
      name: r.name,
      hint: r.hint ?? undefined,
      svg: r.svg,
      size: r.size,
      holeAnchors: r.holeAnchors,
      defaultHole: r.defaultHole ?? undefined,
      defaultColours: r.defaultColours ?? undefined,
      group: 'artwork',
    });
    library.set(id, { record: r, artwork, def, checked: false });
    ordered.push(id);
    for (const key of icons.keys()) if (key.startsWith(`${id}:`)) icons.delete(key);
  }
  publishedLibraryIds = ordered;
  if (persistCache) writeCachedLibrary(records);
  customVersion++;
  listeners.forEach((listener) => listener());
}

/** Replaces the published library shapes shown in the picker and caches them locally for offline use. */
export function setLibraryShapes(records: LibraryShapeRecord[]): void {
  loadLibraryRecords(records, true);
}

/** Published library shapes for a picker category, in the admin's configured order. */
export function listLibraryShapes(category?: LibraryCategory): ShapeDefinition[] {
  return publishedLibraryIds.flatMap((id) => {
    const entry = usableLibrary(id);
    if (!entry) return [];
    if (category && entry.record.category !== category) return [];
    return [entry.def];
  });
}

/** Category of a registered library shape, or null if `id` is not a library shape. */
export function libraryCategoryOf(id: string): LibraryCategory | null {
  return library.get(id)?.record.category ?? null;
}

/** The custom shapes shown in "My shapes" that can be used, oldest first. */
export const listCustomShapes = (): ShapeDefinition[] =>
  [...custom.entries()].flatMap(([id, entry]) => (entry.listed ? (usable(id)?.def ?? []) : []));

/** The artwork a custom or library shape was made from (so design files stay self-contained). */
export const artworkOf = (id: string): ArtworkRecord | undefined => usable(id)?.record ?? usableLibrary(id)?.artwork;

/** For views that list custom or library shapes: `listener` runs whenever one is added or removed. */
export function subscribeCustomShapes(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const customShapesVersion = (): number => customVersion;

export const listShapes = (): readonly ShapeDefinition[] => SHAPES;
export const hasShape = (id: string): boolean => byId.has(id) || usable(id) !== undefined || usableLibrary(id) !== undefined;

export function getShape(id: string): ShapeDefinition {
  return byId.get(id) ?? usable(id)?.def ?? usableLibrary(id)?.def ?? rectangle;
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

// Artwork and published library shapes kept in this browser from an earlier visit. This runs before the saved design is restored.
for (const record of storedArtworks()) registerArtwork(record, { listed: !isStoredUnlisted(record.id) });
// First, so that the published library replaces it where there is one. It stays usable even if that no longer lists it.
loadLibraryRecords([extruder], false);
const cachedLib = readCachedLibrary();
if (cachedLib.length > 0) loadLibraryRecords(cachedLib, false);
