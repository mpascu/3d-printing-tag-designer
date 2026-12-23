/**
 * Where the tour puts its light and its card. Plain arithmetic on rectangles,
 * kept apart from the component so it can be tested without a page.
 */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** The side of the lit part the card sits on. */
export type Side = 'right' | 'left' | 'bottom' | 'top';

export interface Placement {
  left: number;
  top: number;
  /** Null when the card found no room beside the lit part and sits over it. */
  side: Side | null;
  /** How far along the card's edge its pointer goes, so it aims at the lit part. */
  arrow: number;
}

const clamp = (value: number, lo: number, hi: number) => Math.min(Math.max(value, lo), Math.max(lo, hi));

/** The smallest box around all the given ones, or null when there are none. */
export function union(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null;
  const left = Math.min(...boxes.map((b) => b.left));
  const top = Math.min(...boxes.map((b) => b.top));
  const right = Math.max(...boxes.map((b) => b.left + b.width));
  const bottom = Math.max(...boxes.map((b) => b.top + b.height));
  return { left, top, width: right - left, height: bottom - top };
}

/** The part of a box that lies inside another, or null when none of it does. */
export function clip(box: Box, to: Box): Box | null {
  const left = Math.max(box.left, to.left);
  const top = Math.max(box.top, to.top);
  const right = Math.min(box.left + box.width, to.left + to.width);
  const bottom = Math.min(box.top + box.height, to.top + to.height);
  return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null;
}

/** A box grown by `by` on every side, or shrunk when `by` is negative. */
export function inflate(box: Box, by: number): Box {
  return { left: box.left - by, top: box.top - by, width: Math.max(0, box.width + 2 * by), height: Math.max(0, box.height + 2 * by) };
}

const OPPOSITE: Record<Side, Side> = { right: 'left', left: 'right', bottom: 'top', top: 'bottom' };
const TURNED: Record<Side, Side[]> = { right: ['bottom', 'top'], left: ['bottom', 'top'], bottom: ['right', 'left'], top: ['right', 'left'] };

/** The pointer keeps this far from the card's corners, which are rounded. */
const ARROW_INSET = 20;

/**
 * Puts the card beside the lit part: on the side asked for when it fits there,
 * else on the opposite one, else above or below (or left or right). Along that
 * side the card is centred on a part smaller than itself and starts level with
 * a larger one, and is always kept on the screen. With no room on any side the
 * card goes over the lower half of the lit part.
 */
export function placeCard(target: Box, card: Size, viewport: Size, prefer: Side, gap = 14, margin = 12): Placement {
  const right = target.left + target.width;
  const bottom = target.top + target.height;
  const fits: Record<Side, boolean> = {
    right: right + gap + card.width <= viewport.width - margin,
    left: target.left - gap - card.width >= margin,
    bottom: bottom + gap + card.height <= viewport.height - margin,
    top: target.top - gap - card.height >= margin,
  };
  const side = [prefer, OPPOSITE[prefer], ...TURNED[prefer]].find((s) => fits[s]) ?? null;

  /** Where the card starts along the lit part's edge, given both lengths on that axis. */
  const along = (start: number, length: number, cardLength: number, room: number) =>
    clamp(length < cardLength ? start + (length - cardLength) / 2 : start, margin, room - margin - cardLength);
  /** The pointer aims at the middle of the lit part, as near as the card's own edge allows. */
  const aim = (start: number, length: number, cardStart: number, cardLength: number) =>
    clamp(start + length / 2 - cardStart, ARROW_INSET, cardLength - ARROW_INSET);

  if (side === 'right' || side === 'left') {
    const top = along(target.top, target.height, card.height, viewport.height);
    return { left: side === 'right' ? right + gap : target.left - gap - card.width, top, side, arrow: aim(target.top, target.height, top, card.height) };
  }
  if (side === 'bottom' || side === 'top') {
    const left = along(target.left, target.width, card.width, viewport.width);
    return { left, top: side === 'bottom' ? bottom + gap : target.top - gap - card.height, side, arrow: aim(target.left, target.width, left, card.width) };
  }
  return {
    left: clamp(target.left + (target.width - card.width) / 2, margin, viewport.width - margin - card.width),
    top: clamp(bottom - gap - card.height, margin, viewport.height - margin - card.height),
    side: null,
    arrow: 0,
  };
}

/** The middle of the screen, where the tour's welcome goes. */
export function centreCard(card: Size, viewport: Size): Placement {
  return { left: Math.max(0, (viewport.width - card.width) / 2), top: Math.max(0, (viewport.height - card.height) / 2), side: null, arrow: 0 };
}
