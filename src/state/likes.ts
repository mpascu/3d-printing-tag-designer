import { create } from 'zustand';
import { listLiked, setLiked } from '../backend/client';

/** Which gallery designs the user likes, for every heart on the site. */
export const useLikes = create<{ ids: ReadonlySet<string> }>()(() => ({ ids: new Set() }));

export async function loadLikes(): Promise<void> {
  try {
    useLikes.setState({ ids: new Set((await listLiked()).ids) });
  } catch {
    // The hearts stay as they are.
  }
}

const withLike = (id: string, liked: boolean): ReadonlySet<string> => {
  const next = new Set(useLikes.getState().ids);
  if (liked) next.add(id);
  else next.delete(id);
  return next;
};

/** Turns a like on or off. The heart follows at once, and goes back if the server would not have it. */
export async function toggleLike(id: string): Promise<boolean> {
  const liked = !useLikes.getState().ids.has(id);
  useLikes.setState({ ids: withLike(id, liked) });
  try {
    await setLiked(id, liked);
    return liked;
  } catch (err) {
    useLikes.setState({ ids: withLike(id, !liked) });
    throw err;
  }
}
