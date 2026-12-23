import qrcode from 'qrcode-generator';
import { shrinkRegions } from './boolean';
import type { Polygon, Region } from './polygon';

// Any text a user types should scan back as typed, so bytes are UTF-8.
qrcode.stringToBytes = (s: string) => Array.from(new TextEncoder().encode(s));

/**
 * Modules that meet only at a corner would share an edge once extruded, which
 * is not a printable solid. Every dark area is pulled in by this much so they
 * stay apart; it is far below what a printer or a scanner can see.
 */
const QR_CORNER_GAP = 0.03; // mm

const cache = new Map<string, boolean[][] | null>();

/**
 * The QR code for a piece of text as a grid of modules: `[row][column]`, first
 * row at the top, `true` where the module is dark. Uses the smallest code that
 * holds the text at medium error correction. Null when there is nothing to
 * encode or the text is too long for any QR code.
 */
export function qrMatrix(text: string): boolean[][] | null {
  if (cache.has(text)) return cache.get(text)!;
  let modules: boolean[][] | null = null;
  if (text.length > 0) {
    try {
      const qr = qrcode(0, 'M');
      // Digits and upper-case links pack tighter than free text.
      qr.addData(text, /^\d+$/.test(text) ? 'Numeric' : /^[0-9A-Z $%*+\-./:]+$/.test(text) ? 'Alphanumeric' : 'Byte');
      qr.make();
      const n = qr.getModuleCount();
      modules = Array.from({ length: n }, (_, row) => Array.from({ length: n }, (_, col) => qr.isDark(row, col)));
    } catch {
      modules = null; // more text than the largest code holds
    }
  }
  if (cache.size > 50) cache.clear();
  cache.set(text, modules);
  return modules;
}

/**
 * The same link in the form that makes the smallest code. The site's name
 * works in capitals too, and capitals pack tighter. Only for a link to a site
 * as a whole: in what comes after the name, capitals can matter.
 */
export const compactLink = (text: string): string => (/^https?:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(text) ? text.toUpperCase() : text);

/**
 * The dark modules of a QR code as flat regions filling a square (the code
 * itself, without the clear margin a scanner needs around it), ready to be
 * extruded like lettering.
 */
export function qrRegions(modules: boolean[][], square: { cx: number; cy: number; size: number }): Region[] {
  const n = modules.length;
  if (n === 0) return [];
  const m = square.size / n;
  const left = square.cx - square.size / 2;
  const top = square.cy + square.size / 2;

  // One rectangle per run of dark modules in a row.
  const rects: Polygon[] = [];
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (!modules[row][col]) continue;
      const start = col;
      while (col + 1 < n && modules[row][col + 1]) col++;
      const x0 = left + start * m;
      const x1 = left + (col + 1) * m;
      const y1 = top - row * m;
      const y0 = y1 - m;
      rects.push([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]);
    }
  }
  return shrinkRegions(rects, Math.min(QR_CORNER_GAP, m / 10));
}
