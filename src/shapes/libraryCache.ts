import type { HoleAnchor } from '../geometry/fit';
import type { HoleStyle } from '../model/spec';

/**
 * Published library shapes cached in this browser under a separate key from
 * the user's own custom artwork, so they do not count toward the 20-artwork
 * limit and stay available when the backend cannot be reached.
 */
const KEY = 'tag-generator:library:v1';

export type LibraryCategory = 'geometric' | 'labels' | 'objects';

export interface LibraryShapeRecord {
  id: string;
  name: string;
  hint: string | null;
  category: LibraryCategory;
  svg: string;
  size: { min: number; max: number; default: number };
  holeAnchors: HoleAnchor[];
  defaultHole: { enabled: boolean; style: HoleStyle } | null;
  defaultColours: { plate: string; text: string } | null;
  position: number;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readCachedLibrary(): LibraryShapeRecord[] {
  try {
    const raw: unknown = JSON.parse(storage()?.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (x): x is LibraryShapeRecord =>
        typeof x === 'object' &&
        x !== null &&
        typeof (x as LibraryShapeRecord).id === 'string' &&
        typeof (x as LibraryShapeRecord).svg === 'string' &&
        typeof (x as LibraryShapeRecord).name === 'string',
    );
  } catch {
    return [];
  }
}

export function writeCachedLibrary(shapes: LibraryShapeRecord[]): void {
  try {
    storage()?.setItem(KEY, JSON.stringify(shapes));
  } catch {
    // Ignore quota/storage errors; shapes stay active for this session.
  }
}
