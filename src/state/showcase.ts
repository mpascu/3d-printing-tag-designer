import type { DesignColours, DesignDocument } from '../model/document';
import { defaultSpec, sanitizeSpec, type LabelSpec } from '../model/spec';
import { defaultParams, registerArtwork } from '../shapes/registry';

/**
 * Drawings and tags the pages of the site show as pictures: on the first page,
 * and in the AI Creator before anything has been drawn. They are drawn by hand
 * and go through the same code as any artwork.
 */
const DRAWINGS = {
  cat:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M21 46 L22 11 L44 28 Q50 27 56 28 L78 11 L79 46 C84 62 78 86 50 86 C22 86 16 62 21 46 Z" fill="none" stroke="#000" stroke-width="2.80"/><path d="M34 50a4 5 0 1 0 8 0a4 5 0 1 0 -8 0Z" fill="#000"/><path d="M58 50a4 5 0 1 0 8 0a4 5 0 1 0 -8 0Z" fill="#000"/><path d="M46 60 H54 L50 65 Z" fill="#000"/><path d="M50 65 Q50 71 43 70 M50 65 Q50 71 57 70" fill="none" stroke="#000" stroke-width="2.40"/><path d="M28 62 L12 59 M28 67 L13 69 M72 62 L88 59 M72 67 L87 69" fill="none" stroke="#000" stroke-width="1.80"/><path d="M50 30 V38 M43 31 V36 M57 31 V36" fill="none" stroke="#000" stroke-width="1.80"/><path d="M28 34 L28 23 L37 30 M72 34 L72 23 L63 30" fill="none" stroke="#000" stroke-width="1.80"/></svg>',
  catNamed:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g transform="translate(12 0) scale(0.76)"><path d="M21 46 L22 11 L44 28 Q50 27 56 28 L78 11 L79 46 C84 62 78 86 50 86 C22 86 16 62 21 46 Z" fill="none" stroke="#000" stroke-width="2.80"/><path d="M34 50a4 5 0 1 0 8 0a4 5 0 1 0 -8 0Z" fill="#000"/><path d="M58 50a4 5 0 1 0 8 0a4 5 0 1 0 -8 0Z" fill="#000"/><path d="M46 60 H54 L50 65 Z" fill="#000"/><path d="M50 65 Q50 71 43 70 M50 65 Q50 71 57 70" fill="none" stroke="#000" stroke-width="2.40"/><path d="M28 62 L12 59 M28 67 L13 69 M72 62 L88 59 M72 67 L87 69" fill="none" stroke="#000" stroke-width="1.80"/><path d="M50 30 V38 M43 31 V36 M57 31 V36" fill="none" stroke="#000" stroke-width="1.80"/><path d="M28 34 L28 23 L37 30 M72 34 L72 23 L63 30" fill="none" stroke="#000" stroke-width="1.80"/></g><rect x="5" y="76" width="90" height="21" rx="6" fill="none" stroke="#000" stroke-width="1.92"/><rect id="text" x="9" y="79" width="82" height="15"/></svg>',
  rocketNamed:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g transform="translate(12 0) scale(0.76)"><path d="M50 5 C67 18 71 42 66 67 H34 C29 42 33 18 50 5 Z" fill="none" stroke="#000" stroke-width="2.80"/><path d="M32 46 L17 64 V82 L35 68 Z" fill="none" stroke="#000" stroke-width="2.80"/><path d="M68 46 L83 64 V82 L65 68 Z" fill="none" stroke="#000" stroke-width="2.80"/><path d="M39 68 H61 Q61 82 50 95 Q39 82 39 68 Z" fill="none" stroke="#000" stroke-width="2.80"/><path d="M45 71 H55 Q55 79 50 86 Q45 79 45 71 Z" fill="#000"/><path d="M42 36a8 8 0 1 0 16 0a8 8 0 1 0 -16 0Z" fill="none" stroke="#000" stroke-width="2.40"/><path d="M46.5 36a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0Z" fill="#000"/><path d="M33 57 H67 M37 22 H63" fill="none" stroke="#000" stroke-width="1.80"/></g><rect x="5" y="76" width="90" height="21" rx="6" fill="none" stroke="#000" stroke-width="1.92"/><rect id="text" x="9" y="79" width="82" height="15"/></svg>',
  fox:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M15 9 L42 28 Q50 26 58 28 L85 9 L88 50 L50 91 L12 50 Z" fill="none" stroke="#000" stroke-width="2.80"/><path d="M31.4 49a3.6 4.4 0 1 0 7.2 0a3.6 4.4 0 1 0 -7.2 0Z" fill="#000"/><path d="M61.4 49a3.6 4.4 0 1 0 7.2 0a3.6 4.4 0 1 0 -7.2 0Z" fill="#000"/><path d="M45 82a5 4 0 1 0 10 0a5 4 0 1 0 -10 0Z" fill="#000"/><path d="M15 51 Q36 50 50 77 Q64 50 85 51" fill="none" stroke="#000" stroke-width="2.40"/><path d="M23 21 L33 28 L25 36 Z" fill="#000"/><path d="M77 21 L67 28 L75 36 Z" fill="#000"/><path d="M50 30 V40 M44 31 V37 M56 31 V37" fill="none" stroke="#000" stroke-width="1.80"/></svg>',
  mushroom:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M8 50 C8 24 28 10 50 10 C72 10 92 24 92 50 C92 57 85 58 78 58 H22 C15 58 8 57 8 50 Z" fill="none" stroke="#000" stroke-width="2.80"/><path d="M38 58 C40 68 38 76 33 83 Q32 91 40 91 H60 Q68 91 67 83 C62 76 60 68 62 58 Z" fill="none" stroke="#000" stroke-width="2.80"/><path d="M25 36a7 7 0 1 0 14 0a7 7 0 1 0 -14 0Z" fill="#000"/><path d="M48 27a8 8 0 1 0 16 0a8 8 0 1 0 -16 0Z" fill="#000"/><path d="M69.5 44a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0Z" fill="#000"/><path d="M42.1 76a1.9 2.5 0 1 0 3.8 0a1.9 2.5 0 1 0 -3.8 0Z" fill="#000"/><path d="M54.1 76a1.9 2.5 0 1 0 3.8 0a1.9 2.5 0 1 0 -3.8 0Z" fill="#000"/><path d="M46.5 80 Q50 84 53.5 80" fill="none" stroke="#000" stroke-width="1.60"/></svg>',
  bear:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M16 54a34 32 0 1 0 68 0a34 32 0 1 0 -68 0Z" fill="none" stroke="#000" stroke-width="4.00"/><path d="M12 24a12 12 0 1 0 24 0a12 12 0 1 0 -24 0Z" fill="none" stroke="#000" stroke-width="4.00"/><path d="M64 24a12 12 0 1 0 24 0a12 12 0 1 0 -24 0Z" fill="none" stroke="#000" stroke-width="4.00"/><path d="M33.4 48a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0Z" fill="#000"/><path d="M59.4 48a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0Z" fill="#000"/><path d="M44.5 58a5.5 4 0 1 0 11 0a5.5 4 0 1 0 -11 0Z" fill="#000"/><path d="M35 64a15 12 0 1 0 30 0a15 12 0 1 0 -30 0Z" fill="none" stroke="#000" stroke-width="3.60"/><path d="M50 62 V68 M50 68 Q46 72 42 69 M50 68 Q54 72 58 69" fill="none" stroke="#000" stroke-width="3.60"/></svg>',
  dog:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M50 14 C66 14 74 26 75 42 C76 52 72 58 70 66 C67 80 60 87 50 87 C40 87 33 80 30 66 C28 58 24 52 25 42 C26 26 34 14 50 14 Z" fill="none" stroke="#000" stroke-width="2.80"/><path d="M34 20 C18 14 8 34 10 54 C11 66 23 67 26 56 C28 46 28 34 36 26 Z" fill="none" stroke="#000" stroke-width="2.80"/><path d="M66 20 C82 14 92 34 90 54 C89 66 77 67 74 56 C72 46 72 34 64 26 Z" fill="none" stroke="#000" stroke-width="2.80"/><path d="M36.4 44a3.6 4.4 0 1 0 7.2 0a3.6 4.4 0 1 0 -7.2 0Z" fill="#000"/><path d="M56.4 44a3.6 4.4 0 1 0 7.2 0a3.6 4.4 0 1 0 -7.2 0Z" fill="#000"/><path d="M42 57 Q50 52 58 57 Q57 65 50 67 Q43 65 42 57 Z" fill="#000"/><path d="M50 67 V72 M50 72 Q45 78 39 74 M50 72 Q55 78 61 74" fill="none" stroke="#000" stroke-width="2.40"/><path d="M31 24 C20 20 13 36 14 53 C15 61 22 61 23.5 54 C25 44 25 34 31 27 Z" fill="#000"/><path d="M69 24 C80 20 87 36 86 53 C85 61 78 61 76.5 54 C75 44 75 34 69 27 Z" fill="#000"/><path d="M36 36 Q40 33 44 36 M56 36 Q60 33 64 36" fill="none" stroke="#000" stroke-width="1.80"/></svg>',
  dogSolid:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M50 14 C66 14 74 26 75 42 C76 52 72 58 70 66 C67 80 60 87 50 87 C40 87 33 80 30 66 C28 58 24 52 25 42 C26 26 34 14 50 14 Z" fill="#000"/><path d="M34 20 C18 14 8 34 10 54 C11 66 23 67 26 56 C28 46 28 34 36 26 Z" fill="#000"/><path d="M66 20 C82 14 92 34 90 54 C89 66 77 67 74 56 C72 46 72 34 64 26 Z" fill="#000"/></svg>',
} as const;
export type DrawingId = keyof typeof DRAWINGS;

// Registered as this file loads, not when a picture is drawn: registering tells the shape picker, which must not hear of it mid-drawing.
const SHAPES = Object.fromEntries(
  Object.entries(DRAWINGS).map(([id, svg]) => [id, registerArtwork({ id: `site-${id}`, svg, name: id, size: { min: 40, max: 160, default: 80 }, holeAnchors: ['top', 'left', 'right'] }, { listed: false })]),
) as Record<DrawingId, string>;

/** The shape a drawing makes. It is not listed in the picker. */
export const drawingShape = (id: DrawingId): string => SHAPES[id];

/** Just the drawing on its plate, with nothing else on it. */
export const drawingSpec = (shapeId: string): LabelSpec => {
  const plain = defaultSpec();
  return sanitizeSpec({ ...plain, shape: { id: shapeId, params: defaultParams(shapeId) }, text: { ...plain.text, content: '' } });
};
/** A drawing before it has colours: ink on white. */
export const INK: DesignColours = { plate: '#ffffff', text: '#1f2425' };

/** The name on the tags before the visitor has typed one. */
export const FIRST_NAME = 'Luna';

export interface ShowcaseTag extends Pick<DesignDocument, 'spec' | 'colours'> {
  id: 'bone' | 'cat' | 'name' | 'rocket' | 'tag';
}

type Patch = { text?: Partial<LabelSpec['text']>; hole?: Partial<LabelSpec['hole']>; border?: Partial<LabelSpec['border']> };
function tag(shape: string, size: Record<string, number>, patch: Patch): LabelSpec {
  const plain = defaultSpec();
  return sanitizeSpec({
    ...plain,
    shape: { id: shape, params: { ...defaultParams(shape), ...size } },
    text: { ...plain.text, ...patch.text },
    hole: { ...plain.hole, ...patch.hole },
    border: { ...plain.border, ...patch.border },
  });
}

/** The tags lying on the print bed of the first page. They all carry the visitor's own words. */
export function showcaseTags(): ShowcaseTag[] {
  const named = { text: { font: 'fredoka-one', size: 30, padding: 0 }, hole: { enabled: true, style: 'loop', anchor: 'top', diameter: 4 } } as const;
  return [
    { id: 'bone', spec: tag('bone', { size: 78 }, { text: { font: 'luckiest-guy', size: 14 }, border: { enabled: true, matchTextColour: true } }), colours: { plate: '#8e85d1', text: '#1c1838' } },
    { id: 'cat', spec: tag(drawingShape('catNamed'), {}, named), colours: { plate: '#f4b8c8', text: '#3a2430' } },
    { id: 'name', spec: tag('contour', {}, { text: { font: 'lobster', size: 22 }, hole: { enabled: true, anchor: 'left', diameter: 4.5 } }), colours: { plate: '#101418', text: '#28f064' } },
    { id: 'rocket', spec: tag(drawingShape('rocketNamed'), {}, { ...named, text: { ...named.text, font: 'black-ops-one' } }), colours: { plate: '#274690', text: '#ffd23f' } },
    { id: 'tag', spec: tag('tag', { size: 70 }, { text: { font: 'bebas-neue', size: 17 }, hole: { enabled: true, anchor: 'left', diameter: 4.5 }, border: { enabled: true, matchTextColour: true } }), colours: { plate: '#f5cf66', text: '#161616' } },
  ];
}
