import type { PostHogConfig } from 'posthog-js';

/**
 * What a session replay shows of a visit. Text boxes are hidden unless they
 * are inside something marked `data-replay="show"`, so a new one stays hidden
 * until somebody decides otherwise. Marked are the places where a tag is
 * designed: its words are what makes a recording worth watching.
 *
 * Never recorded: passwords and email addresses, and whatever carries
 * `ph-no-capture` (the account menu, and photos given to the AI Creator,
 * which the privacy page says are kept nowhere). `ph-mask` hides plain text.
 */
const SECRET = new Set(['password', 'email']);
/** Controls that hold a choice and not something written. */
const CHOICES = new Set(['range', 'number', 'color', 'select-one', 'select-multiple']);

type Field = Pick<HTMLInputElement, 'type' | 'closest'>;

export function shownInReplay(field: Field): boolean {
  if (SECRET.has(field.type)) return false;
  return CHOICES.has(field.type) || field.closest('[data-replay="show"]') !== null;
}

export const REPLAY: NonNullable<PostHogConfig['session_recording']> = {
  // Everything goes through the function below, which lets the marked ones out.
  maskAllInputs: true,
  maskInputFn: (text, field) => (field && shownInReplay(field as HTMLInputElement) ? text : '*'.repeat(text.length)),
  // The 3D preview is a canvas, which is left blank unless asked for. Pictures that did not change are not sent again.
  captureCanvas: { recordCanvas: true, canvasFps: 4, canvasQuality: '0.5' },
  canvasCapture: { resolutionScale: 0.6 },
};
