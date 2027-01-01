import { create } from 'zustand';
import i18n from '../i18n';
import { documentProblemText } from '../i18n/text';
import type { DesignDocument } from '../model/document';
import { specFromPreset } from '../model/presets';
import { sanitizeSpec, type LabelSpec } from '../model/spec';
import { defaultParams } from '../shapes/registry';
import { presetOf } from './catalogue';
import { FRESH_COLOURS } from './fresh';
import { goTo } from './route';
import { isEdited, useStore, type DesignOrigin, type StartedFrom } from './store';

/**
 * Bringing something into the Workshop: a design, a drawing or a new tag. It
 * replaces what is open there, so work that is nowhere else is asked about
 * first (see `OpeningDialogs`).
 */
export type Opening =
  | { kind: 'design'; document: DesignDocument; from: StartedFrom; designId?: string; origin?: DesignOrigin; onAnswer?(result: 'opened' | 'declined' | 'failed'): void }
  /** A drawing, made into a tag with a preset's values. `room` says it has a place for a name. */
  | { kind: 'shape'; shapeId: string; room: boolean; preset: string | null }
  | { kind: 'new'; preset: string | null };

interface OpeningState {
  /** Waits for an answer. */
  pending: Opening | null;
  /** The choice of a preset for a new tag is open. */
  choosing: boolean;
}
export const useOpening = create<OpeningState>()(() => ({ pending: null, choosing: false }));

/** The text a new tag starts with, in the visitor's language. */
const sample = () => i18n.t('home.sample');

/** A tag made from a drawing, with a preset's values. */
export function tagFromDrawing(shapeId: string, room: boolean, preset: string | null): LabelSpec {
  // With no preset it hangs from a loop: most drawings are made to be carried.
  const defaults = presetOf(preset)?.defaults ?? { hole: { enabled: true, style: 'loop' as const, anchor: 'top' as const } };
  const spec = specFromPreset(defaults, { shape: { id: shapeId, params: defaultParams(shapeId) }, text: room ? sample() : '' });
  // The place for a name is as large as the drawing left it: the text fills it.
  return room ? sanitizeSpec({ ...spec, text: { ...spec.text, size: 30, padding: 0 } }) : spec;
}

function open(what: Opening, onCurrent: boolean): void {
  const store = useStore.getState();
  if (what.kind === 'design') {
    const opened = store.loadDocument(what.document, { designId: what.designId ?? null, origin: what.origin ?? null, from: what.from });
    if (!opened.ok) {
      store.setNotice(documentProblemText(i18n.t, opened));
      what.onAnswer?.('failed');
      return;
    }
    what.onAnswer?.('opened');
  } else if (what.kind === 'new') {
    const preset = presetOf(what.preset);
    store.startTag(specFromPreset(preset?.defaults ?? {}, { text: sample() }), { colours: FRESH_COLOURS, preset: what.preset, from: what.preset ? 'preset' : 'blank' });
  } else if (onCurrent) {
    store.setShape(what.shapeId);
    useStore.setState({ startedFrom: 'ai' });
  } else {
    store.startTag(tagFromDrawing(what.shapeId, what.room, what.preset), { preset: what.preset, from: 'ai' });
  }
  goTo('workshop');
}

export function openInWorkshop(what: Opening): void {
  useOpening.setState({ choosing: false });
  if (isEdited(useStore.getState())) useOpening.setState({ pending: what });
  else open(what, false);
}

export function answerOpening(answer: 'replace' | 'on-current' | 'cancel'): void {
  const { pending } = useOpening.getState();
  useOpening.setState({ pending: null });
  if (!pending) return;
  if (answer !== 'cancel') open(pending, answer === 'on-current');
  else if (pending.kind === 'design') pending.onAnswer?.('declined');
}
