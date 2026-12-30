import { listGeneratedArtworks, listKeptArtworks, type GeneratedArtwork } from '../backend/client';
import { forgetArtwork, keepArtwork } from '../shapes/custom';
import { artworkOf, customShapeId, registerArtwork, unregisterArtwork } from '../shapes/registry';
import { useStore } from './store';

/**
 * AI drawings as shapes. A drawing the user saved is one of "My shapes" and is
 * kept in the browser; any other can be used, but is not listed.
 */
export function registerDrawing(item: GeneratedArtwork): string {
  const record = { id: item.id, svg: item.svg, name: item.name, size: item.size, holeAnchors: item.holeAnchors };
  if (!item.kept) {
    forgetArtwork(item.id);
    return registerArtwork(record, { listed: false });
  }
  const shapeId = registerArtwork(record, { listed: true });
  const inUse = useStore.getState().spec.shape.id;
  const pinned = inUse.startsWith('art:') ? inUse.slice(4) : null;
  for (const dropped of keepArtwork(artworkOf(shapeId) ?? record, pinned)) unregisterArtwork(customShapeId(dropped));
  return shapeId;
}

/** Brings the shapes in line with what the server has for this user. Does nothing for someone it does not know. */
export async function syncDrawings(): Promise<void> {
  const [kept, all] = await Promise.all([listKeptArtworks(), listGeneratedArtworks()]);
  const keptIds = new Set(kept.map((item) => item.id));
  for (const item of all) if (!keptIds.has(item.id)) registerDrawing(item);
  for (const item of kept) registerDrawing(item);
}
