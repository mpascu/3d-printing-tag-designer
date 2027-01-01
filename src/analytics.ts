import posthog from 'posthog-js';
import type { ArtworkStyle } from './backend/client';
import type { ExportFormat } from './export/download';
import type { DesignColours, DocumentProblem } from './model/document';
import type { LabelSpec, TextMode } from './model/spec';
import { categoryOfShape, type ShapeCategory } from './shapes/category';
import { artworkOf, getShape } from './shapes/registry';
import type { Suggestion } from './state/creator';
import type { StartedFrom } from './state/store';
import type { TourStepId, TourTrigger } from './state/tour';
import type { Side } from './viewer/Viewer';

/**
 * What the app reports to PostHog. `Events` is the whole list: an event that
 * is not in it cannot be sent. The dashboards in PostHog refer to these names,
 * so renaming one empties the charts that use it.
 *
 * What a visitor writes is never part of an event: not the text of a tag, not
 * the name of a design, not the description given to the AI creator. A session
 * replay does show what is written on a tag: `src/replay.ts` says what it hides.
 */

/** Whether this build sends analytics: the same test as the one that starts them in `src/main.tsx`. */
export const analyticsEnabled = Boolean(import.meta.env.VITE_POSTHOG_KEY && import.meta.env.VITE_POSTHOG_HOST);
/** Google Ads conversion target (`AW-.../...`) reported when a visitor creates an account, if configured. */
const signupConversion =
  import.meta.env.VITE_GOOGLE_TAG_ID?.trim() && import.meta.env.VITE_GOOGLE_ADS_SIGNUP_CONVERSION?.trim()
    ? import.meta.env.VITE_GOOGLE_ADS_SIGNUP_CONVERSION.trim()
    : null;

/** Where in the app a setting is. */
type Panel = 'shape' | 'text' | 'back' | 'extras' | 'colours';

/** What a design is made of, sent when it is downloaded or saved: these are the features people end up using. */
interface DesignProperties {
  shape_id: string;
  shape_category: ShapeCategory;
  has_artwork: boolean;
  has_text: boolean;
  font_id: string;
  text_style: TextMode;
  has_hole: boolean;
  has_border: boolean;
  is_mirrored: boolean;
  has_back_text: boolean;
  has_back_qr: boolean;
  has_custom_colours: boolean;
}

interface OpenedDesign {
  shape_id: string;
  has_artwork: boolean;
}

/** Where the tour was. The welcome is step 0, and `steps` counts the ones after it. */
interface TourPosition {
  step: TourStepId | 'welcome';
  step_number: number;
  steps: number;
  trigger: TourTrigger;
}

export interface AiRequest {
  /** A new drawing from words or from a photo, or a change to one. */
  kind: 'text' | 'photo' | 'change';
  style: ArtworkStyle;
  text_room: boolean;
  tags: number;
  /** Which ones: names of ours, such as 'cute'. */
  style_tags: string[];
  /** The ready-made change that was clicked, or null for one in the visitor's own words. */
  suggestion: Suggestion | null;
}

interface Events {
  tour_started: { trigger: TourTrigger };
  tour_step_viewed: TourPosition;
  tour_skipped: TourPosition & { method: 'button' | 'escape' | 'window_narrowed'; seconds: number };
  tour_completed: { steps: number; trigger: TourTrigger; seconds: number };

  /** A tab of the shape picker was picked. The one the app opens on is not reported: everyone sees it. */
  shape_tab_viewed: { tab: ShapeCategory; previous_tab: ShapeCategory };
  shape_selected: { shape_id: string; shape_category: ShapeCategory; source: 'picker' };
  custom_shape_deleted: { generated: boolean };

  /** A slider, text box, choice or colour was used. Sent once per setting per visit: see `trackSetting`. */
  setting_adjusted: { panel: Panel; setting: string };
  batch_mode_changed: { batch_enabled: boolean };
  font_selected: { font_id: string; side: Side; reason?: 'missing_characters' };
  text_style_selected: { text_style: TextMode };
  mounting_hole_toggled: { enabled: boolean };
  raised_border_toggled: { enabled: boolean };
  stamp_mirror_toggled: { enabled: boolean };
  back_text_toggled: { enabled: boolean };
  back_qr_toggled: { enabled: boolean };
  /** The 3D preview was turned or zoomed, put back, or flipped to the other side. Sent once each per visit. */
  preview_interacted: { action: PreviewAction };

  export_format_selected: { format: ExportFormat };
  design_downloaded: DesignProperties & { started_from: StartedFrom; preset: string | null; format: ExportFormat; is_batch: boolean; tag_count: number; file_count: number; file_size_bytes: number };
  design_download_failed: DesignProperties & { format: ExportFormat; is_batch: boolean };
  /** A new tag was begun, blank (null) or from a preset. One that was added later is 'other'. */
  new_tag_started: { preset: string | null };
  design_file_exported: OpenedDesign;
  design_file_imported: OpenedDesign;
  design_file_import_failed: { reason: DocumentProblem | 'too-large' };

  design_saved: DesignProperties & { is_new: boolean; started_from: StartedFrom };
  design_save_failed: { reason: string };
  my_designs_opened: undefined;
  design_opened: OpenedDesign;
  design_renamed: undefined;
  design_deleted: undefined;
  saved_design_downloaded: OpenedDesign;
  share_link_created: undefined;
  share_link_copied: undefined;
  share_link_removed: undefined;
  /** Someone arrived by a share link. Declined means they kept the design they already had. */
  share_link_visited: { result: 'opened' | 'declined' | 'failed' };

  /** A tag on the first page was taken into the Workshop. `own_text` says whether the visitor had typed something. */
  showcase_tag_opened: { tag: string; own_text: boolean };
  /** `value` is the style, preset or order that was picked. What was searched for is not sent. */
  gallery_filtered: { by: 'search' } | { by: 'style' | 'preset' | 'sort'; value: string | null };
  gallery_design_viewed: { design_id: string; mine: boolean };
  gallery_link_copied: { design_id: string };
  gallery_design_opened: { design_id: string };
  gallery_design_liked: { design_id: string; liked: boolean };
  gallery_design_reported: { design_id: string };
  /** Publish was clicked. Someone who is not signed in is asked to do that first. */
  publish_started: { signed_in: boolean };
  design_published: { has_preset: boolean; styles: number; style_tags: string[]; text_hidden: boolean; started_from: StartedFrom };
  design_publish_failed: { reason: string };
  design_unpublished: undefined;

  ai_generation_requested: AiRequest & { prompt_length: number };
  ai_generation_succeeded: AiRequest & { artwork_id: string; seconds: number };
  ai_generation_failed: AiRequest & { reason: string; seconds: number };
  ai_generation_refused: AiRequest & { reason: string; seconds: number };
  ai_shape_kept: undefined;
  ai_shape_unkept: undefined;
  ai_shape_deleted: undefined;
  ai_shape_opened: { has_preset: boolean };

  sign_in_opened: undefined;
  user_registered: { provider: string };
  user_signed_in: { provider: string };
  user_signed_out: undefined;
  username_chosen: undefined;
  account_merged: { claimed_designs: number };
  account_deleted: undefined;

  theme_changed: { theme: 'light' | 'dark' };
  language_changed: { from: string; to: string };
}

export type PreviewAction = 'moved' | 'reset' | 'flipped';

export function track<E extends keyof Events>(event: E, ...[properties]: Events[E] extends undefined ? [] : [Events[E]]): void {
  if (analyticsEnabled) posthog.capture(event, properties);
  if (event === 'user_registered') reportSignupConversion();
}

function reportSignupConversion(): void {
  if (!signupConversion || typeof window === 'undefined' || typeof window.gtag !== 'function') return;
  window.gtag('event', 'conversion', {
    send_to: signupConversion,
    value: 1.0,
    currency: 'EUR',
  });
}

/** Reports a move to another page of the site, which the browser does not load and PostHog would not notice. */
export function trackPage(): void {
  if (analyticsEnabled) posthog.capture('$pageview');
}

/** Opening the site once with `?internal` in the address keeps that browser out of the charts from then on. */
const INTERNAL_PARAM = 'internal';

/**
 * Marks this browser as one of our own when the address asks for it, and takes
 * the request out of the address. PostHog remembers the mark on the visitor, so
 * the charts leave out what they do later as well as what they did before.
 */
export function markInternalVisitor(): void {
  const url = new URL(window.location.href);
  if (!analyticsEnabled || !url.searchParams.has(INTERNAL_PARAM)) return;
  posthog.setInternalOrTestUser();
  url.searchParams.delete(INTERNAL_PARAM);
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}

const reported = new Set<string>();

/** Whether this is the first time `what` happens since the page was loaded. */
function firstTime(what: string): boolean {
  if (reported.has(what)) return false;
  reported.add(what);
  return true;
}

/**
 * Reports that a setting was used. Only the first time in a visit: a slider
 * changes dozens of times in one drag, and a text box at every letter. The
 * values people settle on are sent with the download instead.
 */
export function trackSetting(panel: Panel, setting: string): void {
  if (firstTime(`${panel}.${setting}`)) track('setting_adjusted', { panel, setting });
}

export function trackPreview(action: PreviewAction): void {
  if (firstTime(`preview.${action}`)) track('preview_interacted', { action });
}

/** Whole seconds since a moment taken with `Date.now()`. */
export const secondsSince = (start: number): number => Math.round((Date.now() - start) / 1000);

export function designProperties(spec: LabelSpec, colours: DesignColours, texts: string[] = [spec.text.content]): DesignProperties {
  const shape = getShape(spec.shape.id);
  return {
    shape_id: spec.shape.id,
    shape_category: categoryOfShape(spec.shape.id),
    has_artwork: artworkOf(spec.shape.id) !== undefined,
    has_text: texts.some((text) => text.trim() !== ''),
    font_id: spec.text.font,
    text_style: spec.text.mode,
    // Both stay switched on in the settings for a shape that has no room for them, and are not made.
    has_hole: spec.hole.enabled && shape.holeAnchors.length > 0,
    has_border: spec.border.enabled && shape.border !== false,
    is_mirrored: spec.mirror,
    has_back_text: spec.back.text.enabled && spec.back.text.content.trim() !== '',
    has_back_qr: spec.back.qr.enabled && spec.back.qr.content.trim() !== '',
    has_custom_colours: colours.plate !== null || colours.text !== null,
  };
}
