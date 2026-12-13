import { isTypeface, type Typeface } from './typeface';

const cache = new Map<string, Promise<Typeface>>();

/** Fetches a typeface file from public/fonts once and remembers it. */
export function loadTypeface(id: string): Promise<Typeface> {
  let pending = cache.get(id);
  if (!pending) {
    pending = fetch(`${import.meta.env.BASE_URL}fonts/${encodeURIComponent(id)}.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`Font "${id}" could not be loaded (HTTP ${res.status}).`);
        return res.json();
      })
      .then((json: unknown) => {
        if (!isTypeface(json)) throw new Error(`Font "${id}" is not a valid typeface file.`);
        return json;
      });
    // A failed download should be retried next time rather than cached.
    pending.catch(() => cache.delete(id));
    cache.set(id, pending);
  }
  return pending;
}
