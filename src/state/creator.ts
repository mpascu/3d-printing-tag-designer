import { create } from 'zustand';
import { secondsSince, track, type AiRequest } from '../analytics';
import {
  ApiError,
  changeArtwork,
  deleteGeneratedArtwork,
  drawPhoto,
  generateArtwork,
  getQuota,
  keepGeneratedArtwork,
  listGeneratedArtworks,
  unkeepGeneratedArtwork,
  type ArtworkStyle,
  type Drawn,
  type GeneratedArtwork,
  type PhotoResult,
  type QuotaStatus,
} from '../backend/client';
import i18n from '../i18n';
import { customShapeId, registerArtwork, unregisterArtwork } from '../shapes/registry';
import { registerDrawing } from './drawings';
import { useStore } from './store';

/**
 * The AI Creator: what is being asked for, and the conversation about one
 * drawing. A conversation is a list of versions, each of which the server has
 * as a drawing of its own, so one from an earlier visit can be taken up again.
 */
export const MIN_PROMPT = 3;
export const MAX_PROMPT = 300;
export const MAX_TAGS = 3;

export interface Brief {
  mode: 'text' | 'photo';
  prompt: string;
  /** The photo, made smaller, as a `data:` URL. It is kept for this visit only. */
  photo: string | null;
  result: PhotoResult;
  tags: string[];
  lines: ArtworkStyle;
  room: boolean;
  /** Sizes for the tag. It is no part of what is asked of the AI. */
  preset: string | null;
}

const EMPTY: Brief = { mode: 'text', prompt: '', photo: null, result: 'portrait', tags: [], lines: 'line', room: false, preset: null };

interface CreatorState {
  brief: Brief;
  /** Oldest first. Empty while there is no conversation. */
  versions: GeneratedArtwork[];
  /** The version being looked at, which the next change starts from. */
  current: string | null;
  /** The photo this conversation began with, if it began in this visit. */
  photo: string | null;
  /** What was just asked and is being drawn. */
  asking: { text: string; from: string | null } | null;
  error: string | null;
  quota: QuotaStatus | null;
  /** Every drawing the server still has for this user, newest first. */
  drawings: GeneratedArtwork[];
}

export const useCreator = create<CreatorState>()(() => ({ brief: EMPTY, versions: [], current: null, photo: null, asking: null, error: null, quota: null, drawings: [] }));
const set = useCreator.setState;
const get = useCreator.getState;

export const setBrief = (patch: Partial<Brief>): void => set((s) => ({ brief: { ...s.brief, ...patch }, error: null }));

/** Asks for the day's allowance and earlier drawings. Both fail quietly: asking for a drawing says what is wrong. */
export function refreshCreator(): void {
  void getQuota().then(
    (quota) => set({ quota }),
    () => {},
  );
  void listGeneratedArtworks().then(
    (drawings) => {
      drawings.forEach(registerDrawing);
      set({ drawings });
    },
    () => {},
  );
}

async function ask(text: string, from: GeneratedArtwork | null, about: AiRequest, work: () => Promise<Drawn>): Promise<void> {
  if (get().asking) return;
  set({ asking: { text, from: from?.id ?? null }, error: null });
  const startedAt = Date.now();
  track('ai_generation_requested', { ...about, prompt_length: text.length });
  try {
    const { artwork, quota } = await work();
    registerDrawing(artwork);
    set((s) => ({ versions: from ? [...s.versions, artwork] : [artwork], current: artwork.id, drawings: [artwork, ...s.drawings], quota, asking: null }));
    track('ai_generation_succeeded', { ...about, artwork_id: artwork.id, seconds: secondsSince(startedAt) });
  } catch (err) {
    const refused = err instanceof ApiError && (err.status === 429 || err.code === 'generation-disabled' || err.code === 'in-flight');
    track(refused ? 'ai_generation_refused' : 'ai_generation_failed', { ...about, reason: err instanceof ApiError ? err.code : 'network', seconds: secondsSince(startedAt) });
    set({ asking: null, error: err instanceof Error && err.message ? err.message : i18n.t('ai.generateFailed') });
    // The allowance on screen was out of date.
    if (refused) void getQuota().then((quota) => set({ quota }), () => {});
  }
}

export function draw(): void {
  const { brief } = get();
  const prompt = brief.prompt.trim();
  if (brief.mode === 'photo') {
    const { photo, result } = brief;
    if (!photo) return set({ error: i18n.t('ai.photo.missing') });
    set({ photo });
    void ask(prompt, null, { kind: 'photo', style: brief.lines, text_room: brief.room, tags: 0, style_tags: [], suggestion: null }, () => drawPhoto({ image: photo, result, note: prompt, style: brief.lines, textRoom: brief.room }));
    return;
  }
  if (prompt.length < MIN_PROMPT) return set({ error: i18n.t('ai.promptTooShort', { count: MIN_PROMPT }) });
  set({ photo: null });
  void ask(prompt, null, { kind: 'text', style: brief.lines, text_room: brief.room, tags: brief.tags.length, style_tags: brief.tags, suggestion: null }, () => generateArtwork(prompt, { style: brief.lines, textRoom: brief.room, tags: brief.tags }));
}

/** The changes that can be asked for with one click. */
export type Suggestion = 'simpler' | 'detail' | 'thicker' | 'rounder' | 'room' | 'noRoom';

/** Asks for a change to the version being looked at. `textRoom` is given when the change is about room for a name. */
export function change(request: string, { textRoom, suggestion = null }: { textRoom?: boolean; suggestion?: Suggestion | null } = {}): void {
  const text = request.trim();
  const from = get().versions.find((v) => v.id === get().current);
  if (!text || !from) return;
  void ask(text, from, { kind: 'change', style: from.style ?? 'line', text_room: textRoom ?? from.textRoom ?? false, tags: from.tags.length, style_tags: from.tags, suggestion }, () =>
    changeArtwork(from.id, { request: text, ...(textRoom === undefined ? {} : { textRoom }) }),
  );
}

export const chooseVersion = (id: string): void => set({ current: id });

/** Back to an empty form. What was drawn stays under the recent drawings. */
export const newDrawing = (): void => set((s) => ({ versions: [], current: null, photo: null, error: null, brief: { ...EMPTY, mode: s.brief.mode, preset: s.brief.preset } }));

/** Takes up an earlier conversation where it was left. */
export function openThread(threadId: string): void {
  const versions = get()
    .drawings.filter((d) => d.threadId === threadId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const last = versions.at(-1);
  if (last) set({ versions, current: last.id, photo: null, error: null });
}

/** Removes a conversation from the recent drawings. A tag that uses one of its shapes keeps it. */
export async function removeThread(threadId: string): Promise<void> {
  const doomed = get().drawings.filter((d) => d.threadId === threadId);
  try {
    for (const item of doomed) {
      await deleteGeneratedArtwork(item.id);
      const shapeId = customShapeId(item.id);
      if (!item.kept && useStore.getState().spec.shape.id !== shapeId) unregisterArtwork(shapeId);
      set((s) => ({ drawings: s.drawings.filter((d) => d.id !== item.id) }));
    }
    track('ai_shape_deleted');
  } catch (err) {
    set({ error: err instanceof Error && err.message ? err.message : i18n.t('ai.deleteFailed') });
  }
}

/** Puts a version among "My shapes", or takes it out again. */
export async function toggleKept(version: GeneratedArtwork): Promise<void> {
  try {
    const now = await (version.kept ? unkeepGeneratedArtwork : keepGeneratedArtwork)(version.id);
    registerDrawing(now);
    const swap = (list: GeneratedArtwork[]) => list.map((item) => (item.id === now.id ? now : item));
    set((s) => ({ versions: swap(s.versions), drawings: swap(s.drawings), error: null }));
    track(now.kept ? 'ai_shape_kept' : 'ai_shape_unkept');
  } catch (err) {
    set({ error: err instanceof Error && err.message ? err.message : i18n.t('ai.saveFailed') });
  }
}

/** The shape of a version, usable even if it was dropped from the registry in the meantime. */
export const shapeOf = (version: GeneratedArtwork): string =>
  registerArtwork({ id: version.id, svg: version.svg, name: version.name, size: version.size, holeAnchors: version.holeAnchors }, { listed: version.kept });

/** The longest side of a photo as it is sent: enough to see an outline by, and small enough to send quickly. */
const PHOTO_SIDE = 1024;

/**
 * Makes a photo small enough to send. Drawing it again also leaves behind what
 * a camera writes into its files, such as where the photo was taken.
 */
export async function readPhoto(file: File): Promise<string | null> {
  try {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, PHOTO_SIDE / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    // A see-through background would come out black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return null;
  }
}
