import { create } from 'zustand';
import { listGeneratedArtworks, listKeptArtworks, type GeneratedArtwork } from '../backend/client';
import { forgetArtwork, holdArtwork, keepArtwork } from '../shapes/custom';
import { artworkOf, customShapeId, registerArtwork, unregisterArtwork } from '../shapes/registry';
import { useStore } from './store';

/** The style tags each of the user's drawings was made with, by the shape it makes. */
export const useDrawingStyles = create<{ byShape: Readonly<Record<string, string[]>> }>()(() => ({ byShape: {} }));

/**
 * AI drawings as shapes. A drawing the user saved is one of "My shapes" and is
 * kept in the browser; any other can be used, but is not listed, and is kept only
 * while it is on the open tag.
 */
export function registerDrawing(item: GeneratedArtwork): string {
  const shapeId = registerShape(item);
  useDrawingStyles.setState((s) => ({ byShape: { ...s.byShape, [shapeId]: item.tags } }));
  return shapeId;
}

const drop = (ids: string[]) => ids.forEach((id) => unregisterArtwork(customShapeId(id)));

function registerShape(item: GeneratedArtwork): string {
  const record = { id: item.id, svg: item.svg, name: item.name, size: item.size, holeAnchors: item.holeAnchors };
  if (!item.kept) {
    forgetArtwork(item.id);
    const id = registerArtwork(record, { listed: false });
    // The open tag still needs it after a reload.
    if (useStore.getState().spec.shape.id === id) drop(holdArtwork(record));
    return id;
  }
  const shapeId = registerArtwork(record, { listed: true });
  const inUse = useStore.getState().spec.shape.id;
  const pinned = inUse.startsWith('art:') ? inUse.slice(4) : null;
  drop(keepArtwork(artworkOf(shapeId) ?? record, pinned));
  return shapeId;
}

/** Brings the shapes in line with what the server has for this user. Does nothing for someone it does not know. */
export async function syncDrawings(): Promise<void> {
  const [kept, all] = await Promise.all([listKeptArtworks(), listGeneratedArtworks()]);
  const keptIds = new Set(kept.map((item) => item.id));
  for (const item of all) if (!keptIds.has(item.id)) registerDrawing(item);
  for (const item of kept) registerDrawing(item);
}
