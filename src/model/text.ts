/** Parsing of what people type: label text, batch lists, and file names. */

export interface TextLine {
  text: string;
  /** Size relative to the label's text size. 1 for a full-size line. */
  scale: number;
}

export const BATCH_LIMIT = 100;
export const SUBLINE_SCALE = 0.5;

/**
 * Splits label text into lines.
 *   "Title | subtitle"  -> a full-size line with a half-size line under it
 *   "Line 1 // Line 2"  -> two full-size lines
 * Both separators can repeat and be mixed. Empty lines are dropped.
 */
export function parseLines(raw: string): TextLine[] {
  const lines: TextLine[] = [];
  let scale = 1;
  for (const token of raw.split(/(\/\/|\|)/)) {
    if (token === '//') scale = 1;
    else if (token === '|') scale = SUBLINE_SCALE;
    else {
      const text = token.trim();
      if (text) lines.push({ text, scale: lines.length === 0 ? 1 : scale });
    }
  }
  return lines;
}

/** Splits a comma- or newline-separated batch list into label texts. */
export function parseBatch(raw: string): { entries: string[]; truncated: boolean } {
  const all = raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return { entries: all.slice(0, BATCH_LIMIT), truncated: all.length > BATCH_LIMIT };
}

/** A lowercase, filesystem-safe name. Keeps letters and digits from any alphabet. */
export function slugify(text: string, fallback = 'tag'): string {
  const slug = text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || fallback;
}

/** One file name per entry; repeats get -2, -3, … so nothing overwrites. */
export function uniqueFilenames(entries: string[], extension = 'stl'): string[] {
  const seen = new Map<string, number>();
  return entries.map((entry) => {
    const base = slugify(entry);
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return `${count > 1 ? `${base}-${count}` : base}.${extension}`;
  });
}
