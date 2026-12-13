import type { TextArea } from './fit';

/** Ink bounds of one line of text at its own font size, before any shrinking. */
export interface LineBox {
  minX: number;
  minY: number;
  w: number;
  h: number;
}

export interface LayoutInput {
  lines: LineBox[];
  /** Vertical space between lines, in mm at scale 1. */
  gap: number;
  area: TextArea;
  padX: number;
  padY: number;
  align: 'left' | 'center' | 'right';
  offsetY: number;
  /** Upper bound on the scale, used to keep a batch of labels uniform. */
  maxScale?: number;
}

export interface Layout {
  /** 1 means the text fits at the requested size; smaller means it was shrunk. */
  scale: number;
  /** Per line: multiply glyph points by `scale`, then add this offset. */
  offsets: { dx: number; dy: number }[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Places a block of lines inside a text area: shrinks it to fit if needed,
 * centres it vertically (plus the user's nudge), and aligns each line.
 * Returns null when there is no room at all.
 */
export function layoutLines(input: LayoutInput): Layout | null {
  const { lines, gap, area, padX, padY, offsetY } = input;
  if (lines.length === 0) return null;
  const availW = area.w - padX * 2;
  const availH = area.h - padY * 2;
  if (availW <= 0.5 || availH <= 0.5) return null;

  const blockW = Math.max(...lines.map((l) => l.w));
  const blockH = lines.reduce((sum, l) => sum + l.h, 0) + gap * (lines.length - 1);
  if (!(blockW > 0) || !(blockH > 0)) return null;

  let scale = Math.min(1, availW / blockW, availH / blockH);
  if (area.round) {
    // The block's corners must stay inside the ellipse.
    scale = Math.min(scale, 1 / Math.hypot(blockW / availW, blockH / availH));
  }
  if (input.maxScale !== undefined) scale = Math.min(scale, input.maxScale);

  const w = blockW * scale;
  const h = blockH * scale;
  let room = (availH - h) / 2;
  if (area.round) {
    const reach = Math.sqrt(Math.max(0, 1 - (w / availW) ** 2)) * (availH / 2);
    room = reach - h / 2;
  }
  const top = area.cy + clamp(offsetY, -Math.max(0, room), Math.max(0, room)) + h / 2;
  const align = area.round ? 'center' : input.align;

  let used = 0;
  const offsets = lines.map((line) => {
    const lineTop = top - used * scale;
    used += line.h + gap;
    let dx: number;
    if (align === 'left') dx = area.cx - area.w / 2 + padX - line.minX * scale;
    else if (align === 'right') dx = area.cx + area.w / 2 - padX - (line.minX + line.w) * scale;
    else dx = area.cx - (line.minX + line.w / 2) * scale;
    return { dx, dy: lineTop - (line.minY + line.h) * scale };
  });
  return { scale, offsets };
}
