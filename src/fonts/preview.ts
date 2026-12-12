import type { Typeface } from './typeface';

/** Compact SVG outline of a font's name, rendered in the font itself for the picker. */
export interface FontPreview {
  /** SVG path data (y down, 100 units per em). */
  d: string;
  /** Tight viewBox "minX minY width height". */
  vb: string;
  /** Height in ems, so tall scripts and compact sans fonts keep natural relative sizes. */
  emH: number;
  /** Width in ems. */
  emW: number;
}

const UNITS_PER_EM = 100;

/**
 * Turns one line of text into native SVG path commands directly from the
 * bundled typeface's quadratic and cubic curves.
 */
export function fontPreview(face: Typeface, text: string): FontPreview {
  const k = UNITS_PER_EM / face.resolution;
  let x = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const parts: string[] = [];

  const pt = (px: number, py: number) => {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  };
  const r = (n: number) => Math.round(n);

  for (const ch of text) {
    const g = face.glyphs[ch] ?? face.glyphs[ch.toUpperCase()] ?? face.glyphs[ch.toLowerCase()] ?? face.glyphs['?'];
    if (!g) continue;
    const t = (g.o ?? '').split(' ');
    for (let i = 0; i < t.length; ) {
      const cmd = t[i++];
      if (cmd === 'm' || cmd === 'l') {
        const px = (x + Number(t[i++])) * k;
        const py = -Number(t[i++]) * k;
        pt(px, py);
        parts.push(`${cmd.toUpperCase()}${r(px)} ${r(py)}`);
      } else if (cmd === 'q') {
        // typeface.json lists end point first, then control point
        const ex = (x + Number(t[i++])) * k;
        const ey = -Number(t[i++]) * k;
        const cx = (x + Number(t[i++])) * k;
        const cy = -Number(t[i++]) * k;
        pt(ex, ey);
        pt(cx, cy);
        parts.push(`Q${r(cx)} ${r(cy)} ${r(ex)} ${r(ey)}`);
      } else if (cmd === 'b') {
        // typeface.json lists end point first, then the two control points
        const ex = (x + Number(t[i++])) * k;
        const ey = -Number(t[i++]) * k;
        const c1x = (x + Number(t[i++])) * k;
        const c1y = -Number(t[i++]) * k;
        const c2x = (x + Number(t[i++])) * k;
        const c2y = -Number(t[i++]) * k;
        pt(ex, ey);
        pt(c1x, c1y);
        pt(c2x, c2y);
        parts.push(`C${r(c1x)} ${r(c1y)} ${r(c2x)} ${r(c2y)} ${r(ex)} ${r(ey)}`);
      } else if (cmd === 'z') {
        parts.push('Z');
      }
    }
    x += g.ha;
  }

  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) {
    return { d: '', vb: '0 0 1 1', emH: 1, emW: 1 };
  }
  const pad = 2;
  const vx = r(minX - pad);
  const vy = r(minY - pad);
  const vw = r(maxX - minX + pad * 2);
  const vh = r(maxY - minY + pad * 2);
  return {
    d: parts.join(''),
    vb: `${vx} ${vy} ${vw} ${vh}`,
    emH: Math.round(((maxY - minY) / UNITS_PER_EM) * 100) / 100,
    emW: Math.round(((maxX - minX) / UNITS_PER_EM) * 100) / 100,
  };
}
