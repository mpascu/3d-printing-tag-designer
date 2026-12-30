import { memo, useEffect, useId, useState } from 'react';
import { loadTypeface } from '../fonts/loader';
import type { Typeface } from '../fonts/typeface';
import type { DesignColours, DesignDocument } from '../model/document';
import { flatDesign, type FlatDesign } from '../model/flat';
import { partColour } from '../viewer/palette';
import { mix } from './shade';

/**
 * A small picture of a tag, seen from above with its edge showing. It is drawn
 * from outlines that were worked out from the design, never from artwork as it
 * came: see `src/model/flat.ts`.
 */
interface TagPictureProps {
  flat: FlatDesign;
  colours: DesignColours;
  shapeId: string;
  /** What it shows, for someone who cannot see it. Left out where the words are beside it. */
  label?: string;
}

/** The edge is drawn as the same outline again and again, each a little lower. */
const STEPS = [1, 0.75, 0.5, 0.25];

export const TagPicture = memo(function TagPicture({ flat, colours, shapeId, label }: TagPictureProps) {
  const id = useId();
  const [x, y, w, h] = flat.box;
  const depth = Math.max(w, h) * 0.032;
  const pad = depth * 0.8;
  // The pictures are on the same grey in both themes, so the colours are too.
  const plate = partColour('light', 'plate', colours.plate, shapeId);
  const text = partColour('light', 'text', colours.text, shapeId);
  const edge = mix(flat.plate ? plate : text, 68, '#000');
  const solid = flat.plate ? `${id}p` : `${id}a`;
  return (
    <svg className="tag-picture" viewBox={`${x - pad} ${y - pad} ${w + pad * 2} ${h + pad * 2 + depth}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <defs>
        {flat.plate && <path id={`${id}p`} d={flat.plate} fillRule="evenodd" />}
        <path id={`${id}a`} d={flat.art} fillRule="evenodd" />
      </defs>
      {STEPS.map((step) => (
        <use key={step} href={`#${solid}`} y={depth * step} fill={edge} />
      ))}
      {flat.plate && <use href={`#${id}p`} fill={plate} />}
      {flat.border && <path d={flat.border} fillRule="evenodd" fill={flat.borderInText ? text : mix(plate, 84, '#fff')} />}
      {flat.plate && !flat.engraved && <use href={`#${id}a`} y={depth * 0.3} fill={mix(text, 55, edge)} />}
      <use href={`#${id}a`} fill={flat.engraved ? edge : text} />
    </svg>
  );
});

const drawn = new Map<string, FlatDesign | null>();
const MAX_DRAWN = 200;

/** Works out a design's outlines, once for each design. Null when it cannot be drawn. */
export function outlinesOf(design: Pick<DesignDocument, 'spec' | 'artwork'>, font: Typeface | null): FlatDesign | null {
  const key = JSON.stringify([font !== null, design.spec.shape, design.spec.base, design.spec.text, design.spec.hole, design.spec.border, design.artwork?.svg]);
  const known = drawn.get(key);
  if (known !== undefined) return known;
  let flat: FlatDesign | null = null;
  try {
    flat = flatDesign(design, font);
  } catch {
    // A picture is not worth losing the page over.
  }
  if (drawn.size >= MAX_DRAWN) drawn.clear();
  drawn.set(key, flat);
  return flat;
}

/** A picture of a design that is at hand. It shows the shape at once and the lettering when the font is there. */
export function DesignPicture({ design, label }: { design: Pick<DesignDocument, 'spec' | 'colours' | 'artwork'>; label?: string }) {
  const [font, setFont] = useState<{ id: string; face: Typeface } | null>(null);
  const wanted = design.spec.text.content.trim() ? design.spec.text.font : null;
  useEffect(() => {
    if (wanted === null) return;
    let live = true;
    loadTypeface(wanted).then(
      (face) => live && setFont({ id: wanted, face }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [wanted]);
  const flat = outlinesOf(design, font && font.id === wanted ? font.face : null);
  return flat && <TagPicture flat={flat} colours={design.colours} shapeId={design.spec.shape.id} label={label} />;
}
