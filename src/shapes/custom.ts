import { cleanArtworkRecord, type ArtworkRecord } from './artwork';

/**
 * Custom artwork kept in this browser, so a design that uses a custom shape
 * is still there after a reload. The registry reads it when it is first
 * imported, which is before the saved design is restored. Outside a browser
 * there is nothing to read or write, and everything here does nothing.
 */
const KEY = 'tag-generator:artworks:v1';

export const MAX_STORED_ARTWORKS = 20;
/** Counted in characters of SVG, which is what fills the browser's storage. */
export const MAX_STORED_BYTES = 2_000_000;

interface Entry {
  record: ArtworkRecord;
  usedAt: number;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function read(): Entry[] {
  try {
    const saved: unknown = JSON.parse(storage()?.getItem(KEY) ?? '[]');
    if (!Array.isArray(saved)) return [];
    return saved.flatMap((item: { record?: unknown; usedAt?: unknown } | null) => {
      const record = cleanArtworkRecord(item?.record);
      return record ? [{ record, usedAt: typeof item?.usedAt === 'number' ? item.usedAt : 0 }] : [];
    });
  } catch {
    return [];
  }
}

let entries = read();

/** 'full' when the browser has no room left; 'failed' for anything else, such as storage being switched off. */
function write(): 'ok' | 'full' | 'failed' {
  try {
    storage()?.setItem(KEY, JSON.stringify(entries));
    return 'ok';
  } catch (err) {
    const name = (err as { name?: unknown } | null)?.name;
    return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' ? 'full' : 'failed';
  }
}

export const storedArtworks = (): ArtworkRecord[] => entries.map((entry) => entry.record);

/**
 * Stores an artwork as the most recently used. Older artwork is dropped to
 * stay within the limits, least recently used first, but never `pinned` (the
 * artwork of the current design) or the one being stored. Returns the ids of
 * what was dropped.
 */
export function keepArtwork(record: ArtworkRecord, pinned: string | null = null, now = Date.now()): string[] {
  entries = [...entries.filter((entry) => entry.record.id !== record.id), { record, usedAt: now }];
  const dropped: string[] = [];
  const dropOldest = (): boolean => {
    const oldest = entries
      .filter((entry) => entry.record.id !== record.id && entry.record.id !== pinned)
      .reduce<Entry | null>((least, entry) => (least && least.usedAt <= entry.usedAt ? least : entry), null);
    if (!oldest) return false;
    entries = entries.filter((entry) => entry !== oldest);
    dropped.push(oldest.record.id);
    return true;
  };
  const size = () => entries.reduce((sum, entry) => sum + entry.record.svg.length, 0);

  while (entries.length > MAX_STORED_ARTWORKS || size() > MAX_STORED_BYTES) {
    if (!dropOldest()) break;
  }
  // When the browser is out of room, make some. The new shape works for this session either way.
  while (write() === 'full') {
    if (!dropOldest()) break;
  }
  return dropped;
}

/** Marks an artwork as just used, so it is the last to be dropped. */
export function touchArtwork(id: string, now = Date.now()): void {
  const entry = entries.find((e) => e.record.id === id);
  if (!entry) return;
  entry.usedAt = now;
  write();
}

export function forgetArtwork(id: string): void {
  if (!entries.some((entry) => entry.record.id === id)) return;
  entries = entries.filter((entry) => entry.record.id !== id);
  write();
}
