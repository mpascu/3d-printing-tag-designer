import { checkArtwork, cleanArtworkRecord, type ArtworkProblem, type ArtworkRecord } from '../shapes/artwork';
import { artworkOf, customShape, isCustomShapeId } from '../shapes/registry';
import type { ShapeDefinition } from '../shapes/types';
import { sanitizeSpec, type LabelSpec } from './spec';

/**
 * A design document is one tag written out as JSON: its settings, the two
 * colours picked for it and, when its shape is a custom one, the artwork the
 * shape is made from, so the file is complete on its own. It is the format for
 * design files and for anything that stores or passes on a design. A batch
 * list is not part of it.
 */
export const DOCUMENT_FORMAT = '3dtag-design';
export const DOCUMENT_VERSION = 1;
/** A design file larger than this is not read. */
export const MAX_DOCUMENT_BYTES = 1_000_000;

export interface DesignColours {
  /** Null means the colour was never picked, so the shape's or the theme's default applies. */
  plate: string | null;
  text: string | null;
}

export interface DesignDocument {
  format: typeof DOCUMENT_FORMAT;
  version: typeof DOCUMENT_VERSION;
  name?: string;
  spec: LabelSpec;
  colours: DesignColours;
  artwork?: ArtworkRecord;
}

export type DocumentProblem = 'not-a-design' | 'newer-version' | 'bad-artwork';

export type ParsedDocument =
  | {
      ok: true;
      document: DesignDocument;
      /** The design used a custom shape whose artwork is not available, so it has the default shape instead. */
      shapeMissing: boolean;
    }
  | {
      ok: false;
      reason: DocumentProblem;
      message: string;
      /** With `bad-artwork`: what was wrong with the artwork, when a check found it. */
      artworkProblem?: ArtworkProblem;
    };

const MESSAGES: Record<DocumentProblem, string> = {
  'not-a-design': 'This file is not a design file.',
  'newer-version': 'This design file needs a newer version of the app.',
  'bad-artwork': 'The artwork in this file could not be used.',
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A six-digit hex colour, or null for anything else. */
export const hexColour = (value: unknown): string | null =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;

export function toDocument(spec: LabelSpec, colours: DesignColours, name?: string): DesignDocument {
  const artwork = artworkOf(spec.shape.id);
  return {
    format: DOCUMENT_FORMAT,
    version: DOCUMENT_VERSION,
    ...(name?.trim() ? { name: name.trim() } : {}),
    spec,
    colours: { plate: hexColour(colours.plate), text: hexColour(colours.text) },
    ...(artwork ? { artwork } : {}),
  };
}

/**
 * Reads a design document from untrusted input. The settings go through
 * `sanitizeSpec` and the artwork through `checkArtwork`; nothing is added to
 * the shape registry. `knownFonts` is passed in so this module stays UI-free.
 */
export function parseDocument(input: unknown, knownFonts?: readonly string[]): ParsedDocument {
  const fail = (reason: DocumentProblem, artwork?: { problem: ArtworkProblem; message: string }): ParsedDocument => ({
    ok: false,
    reason,
    message: artwork ? `${MESSAGES[reason]} ${artwork.message}` : MESSAGES[reason],
    ...(artwork ? { artworkProblem: artwork.problem } : {}),
  });
  if (!isRecord(input) || input.format !== DOCUMENT_FORMAT) return fail('not-a-design');
  if (typeof input.version !== 'number' || !Number.isInteger(input.version) || input.version < 1) return fail('not-a-design');
  if (input.version > DOCUMENT_VERSION) return fail('newer-version');

  let specIn = input.spec;
  const shapeIn = isRecord(specIn) ? specIn.shape : null;
  const wanted = isRecord(shapeIn) && typeof shapeIn.id === 'string' ? shapeIn.id : null;
  const wantsCustom = wanted !== null && isCustomShapeId(wanted);

  let artwork: ArtworkRecord | undefined;
  let shape: ShapeDefinition | undefined;
  if (input.artwork !== undefined) {
    const record = cleanArtworkRecord(input.artwork);
    const check = checkArtwork(record?.svg);
    if (!record || !check.ok) return fail('bad-artwork', check.ok ? undefined : check);
    if (wantsCustom && isRecord(specIn) && isRecord(shapeIn)) {
      artwork = record;
      shape = customShape(record);
      specIn = { ...specIn, shape: { ...shapeIn, id: shape.id } };
    }
  }

  const spec = sanitizeSpec(specIn, knownFonts, shape);
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 80) : '';
  // A design that names a custom shape without bringing its artwork still works where that artwork is already known.
  artwork ??= artworkOf(spec.shape.id);
  return {
    ok: true,
    shapeMissing: wantsCustom && !isCustomShapeId(spec.shape.id),
    document: {
      format: DOCUMENT_FORMAT,
      version: DOCUMENT_VERSION,
      ...(name ? { name } : {}),
      spec,
      colours: { plate: hexColour(isRecord(input.colours) ? input.colours.plate : null), text: hexColour(isRecord(input.colours) ? input.colours.text : null) },
      ...(artwork ? { artwork } : {}),
    },
  };
}
