import { getShape, libraryCategoryOf } from './registry';

/** The groups the picker sorts shapes into, each under a tab of its own. */
export type ShapeCategory = 'geometric' | 'labels' | 'objects' | 'custom';

const LABEL_SHAPE_IDS = new Set(['contour', 'tag', 'stake']);

export function categoryOfShape(id: string): ShapeCategory {
  const libCat = libraryCategoryOf(id);
  if (libCat) return libCat;
  if (LABEL_SHAPE_IDS.has(id)) return 'labels';
  const group = getShape(id).group;
  if (group === 'basic' || group === 'geometric') return 'geometric';
  if (group === 'custom') return 'custom';
  return 'objects';
}
