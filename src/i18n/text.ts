import type { TFunction } from 'i18next';
import type { FontStyle } from '../fonts/catalog';
import type { Issue } from '../model/build';
import type { ParsedDocument } from '../model/document';
import { MAX_ARTWORK_BYTES, type ArtworkProblem } from '../shapes/artwork';
import type { ShapeDefinition } from '../shapes/types';
import en from './locales/en.json';

/**
 * Translations of the text that comes out of the shared model code. That
 * code is also built by the backend, so it cannot use translations itself:
 * it keeps its English and gives each message a code, and these functions
 * find the words for the interface. Anything they do not recognise is shown
 * as it was given, which is right for names a person or an admin typed.
 */
type BuiltInShape = keyof typeof en.shapes;
type ParamLabel = keyof typeof en.paramLabels;

const isBuiltIn = (id: string): id is BuiltInShape => Object.hasOwn(en.shapes, id);
const hasHint = (id: BuiltInShape): id is Extract<BuiltInShape, 'contour' | 'sweater'> => 'hint' in en.shapes[id];

/** Parameter labels are found by their English text, because two shapes can use one key for different things. */
const PARAM_KEYS = new Map(Object.entries(en.paramLabels).map(([key, label]) => [label, key as ParamLabel]));

export function shapeName(t: TFunction, shape: ShapeDefinition): string {
  return isBuiltIn(shape.id) ? t(`shapes.${shape.id}.name`) : shape.name;
}

export function shapeHint(t: TFunction, shape: ShapeDefinition): string | undefined {
  return isBuiltIn(shape.id) && hasHint(shape.id) ? t(`shapes.${shape.id}.hint`) : shape.hint;
}

export function paramLabel(t: TFunction, label: string): string {
  const key = PARAM_KEYS.get(label);
  return key ? t(`paramLabels.${key}`) : label;
}

export function unitLabel(t: TFunction, unit: string): string {
  return unit === 'mm' ? t('units.mm') : unit;
}

export function fontGroupLabel(t: TFunction, style: FontStyle): string {
  return t(`fonts.groups.${style}`);
}

export function issueText(t: TFunction, issue: Issue): string {
  return t(`warnings.${issue.code}`);
}

export function artworkProblemText(t: TFunction, problem: ArtworkProblem): string {
  return t(`artwork.${problem}`, { limit: MAX_ARTWORK_BYTES / 1024 });
}

/** Why a design file was refused, with what was wrong with its artwork when that is known. */
export function documentProblemText(t: TFunction, parsed: Extract<ParsedDocument, { ok: false }>): string {
  const reason = t(`document.${parsed.reason}`);
  return parsed.artworkProblem ? `${reason} ${artworkProblemText(t, parsed.artworkProblem)}` : reason;
}

type KnownPreset = keyof typeof en.presets.names;
type KnownStyle = keyof typeof en.styles.names;
const isKnownPreset = (slug: string): slug is KnownPreset => Object.hasOwn(en.presets.names, slug);
const isKnownStyle = (slug: string): slug is KnownStyle => Object.hasOwn(en.styles.names, slug);

/** Presets and styles are looked up by slug. One that was added later is shown with the name it was given. */
export const presetName = (t: TFunction, preset: { slug: string; name: string }): string => (isKnownPreset(preset.slug) ? t(`presets.names.${preset.slug}.name`) : preset.name);
export const presetHint = (t: TFunction, preset: { slug: string; hint: string | null }): string | null => (isKnownPreset(preset.slug) ? t(`presets.names.${preset.slug}.hint`) : preset.hint);
export const styleName = (t: TFunction, style: { slug: string; name: string }): string => (isKnownStyle(style.slug) ? t(`styles.names.${style.slug}`) : style.name);
