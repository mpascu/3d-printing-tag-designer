import type { DesignColours, DesignDocument } from '../model/document';
import type { LabelSpec } from '../model/spec';
import type { FlatDesign } from '../model/flat';
import type { Preset } from '../model/presets';
import type { ArtworkRecord } from '../shapes/artwork';
import type { LibraryShapeRecord } from '../shapes/libraryCache';
import i18n from '../i18n';
import { ensureSession, getAccessToken, isCurrentSessionAnonymous, renewAnonymousSession } from './auth';
import { apiErrorText, type FallbackKey } from './errors';

export interface DesignSummary {
  id: string;
  name: string;
  shapeId: string;
  shareId: string | null;
  createdAt: string;
  updatedAt: string;
  spec?: LabelSpec;
  colours?: DesignColours;
  artwork?: ArtworkRecord;
  artworkRemoved?: boolean;
}

export interface SavedDesign {
  id: string;
  name: string;
  shareId: string | null;
  createdAt: string;
  updatedAt: string;
  document: DesignDocument;
  /** True when the custom artwork this design used was hidden or deleted. */
  artworkRemoved?: boolean;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly resetAt?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface QuotaStatus {
  enabled: boolean;
  limit: number;
  used: number;
  remaining: number;
  /** Changes to drawings are counted apart from new ones. */
  changes: { limit: number; used: number; remaining: number };
  /** Whether a drawing can be made from a photo right now. */
  photos: boolean;
  resetAt: string;
}

export interface GeneratedArtwork {
  id: string;
  name: string;
  prompt: string | null;
  svg: string;
  size: { min: number; max: number; default: number };
  holeAnchors: ('top' | 'bottom' | 'left' | 'right')[];
  kept: boolean;
  createdAt: string;
  /** A drawing and the changes made to it share one. */
  threadId: string;
  /** The version this one was made from. */
  parentId: string | null;
  style: ArtworkStyle | null;
  textRoom: boolean | null;
  tags: string[];
  fromPhoto: boolean;
}

const baseUrl = () => (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');

/** An error for a request that got no answer. `message` is already in the visitor's language. */
function networkError(message: string): ApiError {
  return new ApiError(message, 'network', 0);
}

/**
 * Turns a refusal from the server into an error worded in the visitor's
 * language. The server's own message is in English; its code is what counts.
 */
async function parseError(response: Response, fallback: FallbackKey): Promise<ApiError> {
  // Some limits are worded differently for someone who has not signed in.
  const who = { anonymous: await isCurrentSessionAnonymous().catch(() => false) };
  try {
    const body = (await response.json()) as { error?: unknown; message?: unknown; resetAt?: unknown };
    if (typeof body.message === 'string' && body.message.trim()) {
      const code = typeof body.error === 'string' ? body.error : 'api-error';
      return new ApiError(
        apiErrorText(code, response.status, body.message, fallback, who),
        code,
        response.status,
        typeof body.resetAt === 'string' ? body.resetAt : undefined,
      );
    }
  } catch {
    // Non-JSON response, such as a proxy error page.
  }
  return new ApiError(apiErrorText('api-error', response.status, null, fallback), 'api-error', response.status);
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean; fallback?: FallbackKey } = {},
): Promise<T> {
  const api = baseUrl();
  if (!api) throw networkError(i18n.t('errors.noBackend'));
  const fallback: FallbackKey = options.fallback ?? 'errors.server';

  const send = async (token: string | null) => {
    try {
      return await fetch(`${api}${path}`, {
        method: options.method ?? 'GET',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch {
      throw networkError(i18n.t(fallback));
    }
  };

  let token: string | null = null;
  if (options.auth) {
    try {
      token = await ensureSession();
    } catch (err) {
      throw networkError(err instanceof Error ? err.message : i18n.t(fallback));
    }
  }

  let response = await send(token);
  // If an anonymous session expired or was cleaned up on the server, start a fresh one and retry once.
  if (options.auth && response.status === 401 && (await isCurrentSessionAnonymous())) {
    try {
      token = await renewAnonymousSession();
      response = await send(token);
    } catch {
      throw await parseError(response, fallback);
    }
  }

  if (!response.ok) throw await parseError(response, fallback);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Lists saved designs if this browser already has an identity; returns empty without creating one. */
export async function listDesigns(): Promise<DesignSummary[]> {
  const existing = await getAccessToken();
  if (!existing) return [];
  const data = await request<{ designs: DesignSummary[] }>('/api/designs', {
    auth: true,
    fallback: 'errors.loadDesigns',
  });
  return data.designs;
}

export function getDesign(id: string): Promise<SavedDesign> {
  return request<SavedDesign>(`/api/designs/${encodeURIComponent(id)}`, {
    auth: true,
    fallback: 'errors.openDesign',
  });
}

export function saveDesign(document: DesignDocument, id: string | null): Promise<SavedDesign> {
  if (id) {
    return request<SavedDesign>(`/api/designs/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: document,
      auth: true,
      fallback: 'errors.save',
    });
  }
  return request<SavedDesign>('/api/designs', {
    method: 'POST',
    body: document,
    auth: true,
    fallback: 'errors.save',
  });
}

export function renameDesign(id: string, name: string): Promise<SavedDesign> {
  return request<SavedDesign>(`/api/designs/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: { name },
    auth: true,
    fallback: 'errors.rename',
  });
}

export function deleteDesign(id: string): Promise<void> {
  return request<void>(`/api/designs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    auth: true,
    fallback: 'errors.deleteDesign',
  });
}

export async function shareDesign(id: string): Promise<string> {
  const data = await request<{ shareId: string }>(`/api/designs/${encodeURIComponent(id)}/share`, {
    method: 'POST',
    auth: true,
    fallback: 'errors.share',
  });
  return data.shareId;
}

export function unshareDesign(id: string): Promise<void> {
  return request<void>(`/api/designs/${encodeURIComponent(id)}/share`, {
    method: 'DELETE',
    auth: true,
    fallback: 'errors.unshare',
  });
}

/** Loads a shared design by its link identifier, with no identity required. */
export async function getSharedDesign(shareId: string): Promise<DesignDocument> {
  const data = await request<{ document: DesignDocument }>(`/api/shared/${encodeURIComponent(shareId)}`, {
    auth: false,
    fallback: 'errors.loadShared',
  });
  return data.document;
}

/** Requests a 1-hour merge ticket for the current anonymous session. */
export async function createClaimTicket(): Promise<string> {
  const data = await request<{ ticket: string }>('/api/account/claim-ticket', {
    method: 'POST',
    auth: true,
    fallback: 'errors.claimTicket',
  });
  return data.ticket;
}

/** Merges an anonymous session's saved designs and artwork into the currently signed-in account. */
export function claimAccount(ticket: string): Promise<{ claimedDesigns: number }> {
  return request<{ claimedDesigns: number }>('/api/account/claim', {
    method: 'POST',
    body: { ticket },
    auth: true,
    fallback: 'errors.claim',
  });
}

/** The name the signed-in user publishes under, or null while they have not chosen one. */
export async function getUsername(): Promise<string | null> {
  return (await request<{ username: string | null }>('/api/me', { auth: true, fallback: 'errors.username' })).username;
}

/** Chooses it. This can be done once. */
export async function chooseUsername(username: string): Promise<string> {
  return (await request<{ username: string }>('/api/account/username', { method: 'PUT', body: { username }, auth: true, fallback: 'errors.username' })).username;
}

/** Permanently deletes the signed-in user's account and all of their saved designs, artwork and share links. */
export function deleteAccount(): Promise<void> {
  return request<void>('/api/account', {
    method: 'DELETE',
    auth: true,
    fallback: 'errors.deleteAccount',
  });
}

/** Reads the current day's AI generation allowance without creating an anonymous session. */
export async function getQuota(): Promise<QuotaStatus> {
  const token = await getAccessToken();
  const api = baseUrl();
  if (!api) throw networkError(i18n.t('errors.noBackend'));
  let response: Response;
  try {
    response = await fetch(`${api}/api/quota`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  } catch {
    throw networkError(i18n.t('errors.quotaUnreachable'));
  }
  if (!response.ok) throw await parseError(response, 'errors.quota');
  return (await response.json()) as QuotaStatus;
}

export type ArtworkStyle = 'bold' | 'line' | 'detailed';

export interface GenerateChoices {
  style: ArtworkStyle;
  /** Whether the shape should leave a clear area for the tag's text. */
  textRoom: boolean;
  /** Style tags, by slug. */
  tags?: string[];
}

export interface Drawn {
  artwork: GeneratedArtwork;
  quota: QuotaStatus;
}

/** Generates a 2D SVG shape from a short prompt via the backend. */
export function generateArtwork(prompt: string, choices: GenerateChoices): Promise<Drawn> {
  return request<Drawn>('/api/artworks/generate', {
    method: 'POST',
    body: { prompt, style: choices.style, textRoom: choices.textRoom, ...(choices.tags?.length ? { tags: choices.tags } : {}) },
    auth: true,
    fallback: 'errors.generate',
  });
}

/** Makes a new version of one of the user's drawings. The version it starts from stays. */
export function changeArtwork(id: string, change: { request: string; textRoom?: boolean }): Promise<Drawn> {
  return request<Drawn>(`/api/artworks/${encodeURIComponent(id)}/change`, { method: 'POST', body: change, auth: true, fallback: 'errors.generate' });
}

export type PhotoResult = 'portrait' | 'silhouette';

/** Draws what is in a photo, given as a `data:` URL. */
export function drawPhoto(input: { image: string; result: PhotoResult; note: string; style: ArtworkStyle; textRoom: boolean }): Promise<Drawn> {
  return request<Drawn>('/api/artworks/from-photo', { method: 'POST', body: input, auth: true, fallback: 'errors.generate' });
}

/** Lists the user's kept AI shapes if this browser already has an identity; returns empty without creating one. */
export async function listKeptArtworks(): Promise<GeneratedArtwork[]> {
  const existing = await getAccessToken();
  if (!existing) return [];
  const data = await request<{ artworks: GeneratedArtwork[] }>('/api/artworks', {
    auth: true,
    fallback: 'errors.loadKept',
  });
  return data.artworks;
}

/** Lists all historic generated AI shapes for this user if this browser already has an identity. */
export async function listGeneratedArtworks(): Promise<GeneratedArtwork[]> {
  const existing = await getAccessToken();
  if (!existing) return [];
  const data = await request<{ artworks: GeneratedArtwork[] }>('/api/artworks?all=true', {
    auth: true,
    fallback: 'errors.loadGenerated',
  });
  return data.artworks;
}

export async function keepGeneratedArtwork(id: string): Promise<GeneratedArtwork> {
  const data = await request<{ artwork: GeneratedArtwork }>(`/api/artworks/${encodeURIComponent(id)}/keep`, {
    method: 'POST',
    auth: true,
    fallback: 'errors.keep',
  });
  return data.artwork;
}

export async function unkeepGeneratedArtwork(id: string): Promise<GeneratedArtwork> {
  const data = await request<{ artwork: GeneratedArtwork }>(`/api/artworks/${encodeURIComponent(id)}/keep`, {
    method: 'DELETE',
    auth: true,
    fallback: 'errors.unkeep',
  });
  return data.artwork;
}

export function deleteGeneratedArtwork(id: string): Promise<void> {
  return request<void>(`/api/artworks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    auth: true,
    fallback: 'errors.deleteGenerated',
  });
}

/** Fetches published library shapes from the backend with no identity required. */
export async function getPublicLibrary(): Promise<LibraryShapeRecord[]> {
  const data = await request<{ shapes: LibraryShapeRecord[] }>('/api/library', {
    auth: false,
    fallback: 'errors.library',
  });
  return data.shapes;
}

// ── Gallery ──

export interface Catalogue {
  presets: Preset[];
  styles: { slug: string; name: string }[];
  /** Whether designs say how many people like them. */
  showLikes: boolean;
}

export const getCatalogue = (): Promise<Catalogue> => request<Catalogue>('/api/catalogue', { fallback: 'errors.gallery' });

export interface GalleryItem {
  id: string;
  name: string;
  author: string;
  preset: string | null;
  styles: string[];
  shapeId: string;
  colours: DesignColours;
  preview: FlatDesign | null;
  publishedAt: string | null;
  /** Left out unless like counts are shown. */
  likes?: number;
}

export type GalleryStatus = 'waiting' | 'public' | 'rejected' | 'hidden';
/** One the user sent themselves. */
export interface OwnGalleryItem extends GalleryItem {
  status: GalleryStatus;
  createdAt: string;
}

export type GallerySort = 'popular' | 'newest' | 'likes';
export interface GalleryQuery {
  q?: string;
  preset?: string;
  styles?: string[];
  sort?: GallerySort;
  offset?: number;
}

const queryOf = ({ q, preset, styles, sort, offset }: GalleryQuery): string => {
  const params = new URLSearchParams();
  if (q?.trim()) params.set('q', q.trim());
  if (preset) params.set('preset', preset);
  if (styles?.length) params.set('styles', styles.join(','));
  if (sort) params.set('sort', sort);
  if (offset) params.set('offset', String(offset));
  const query = params.toString();
  return query ? `?${query}` : '';
};

export const listGallery = (query: GalleryQuery = {}): Promise<{ designs: GalleryItem[]; more: boolean }> => request(`/api/gallery${queryOf(query)}`, { fallback: 'errors.gallery' });

/** What the user likes. Empty, without creating an identity, for someone who has none yet. */
export async function listLiked(query: GalleryQuery = {}): Promise<{ ids: string[]; designs: GalleryItem[]; more: boolean }> {
  if (!(await getAccessToken())) return { ids: [], designs: [], more: false };
  return request(`/api/gallery/liked${queryOf(query)}`, { auth: true, fallback: 'errors.gallery' });
}

export async function listPublished(): Promise<OwnGalleryItem[]> {
  if (!(await getAccessToken())) return [];
  return (await request<{ designs: OwnGalleryItem[] }>('/api/gallery/mine', { auth: true, fallback: 'errors.gallery' })).designs;
}

/** One design with everything needed to open it. The user's own can be read before it is public. */
export async function getGalleryDesign(id: string): Promise<{ design: GalleryItem & { status?: GalleryStatus }; document: DesignDocument }> {
  return request(`/api/gallery/${encodeURIComponent(id)}`, { auth: (await getAccessToken()) !== null, fallback: 'errors.openDesign' });
}

export async function publishDesign(input: { document: DesignDocument; name: string; preset: string | null; styles: string[] }): Promise<OwnGalleryItem> {
  return (await request<{ design: OwnGalleryItem }>('/api/gallery', { method: 'POST', body: input, auth: true, fallback: 'errors.publish' })).design;
}

export const unpublishDesign = (id: string): Promise<void> => request(`/api/gallery/${encodeURIComponent(id)}`, { method: 'DELETE', auth: true, fallback: 'errors.unpublish' });
export const setLiked = (id: string, liked: boolean): Promise<void> => request(`/api/gallery/${encodeURIComponent(id)}/like`, { method: liked ? 'PUT' : 'DELETE', auth: true, fallback: 'errors.like' });
export const reportDesign = (id: string): Promise<void> => request(`/api/gallery/${encodeURIComponent(id)}/report`, { method: 'POST', auth: true, fallback: 'errors.report' });

/** Tells the gallery that a design was opened in the Workshop or downloaded. Nobody waits for it, and it may fail. */
export function countUse(id: string, kind: 'open' | 'download'): void {
  void request(`/api/gallery/${encodeURIComponent(id)}/used`, { method: 'POST', body: { kind } }).catch(() => {});
}

/**
 * The link to a shared design. It points at the root address, not at the
 * folder of the language it was made in, so whoever opens it gets their own
 * language.
 */
export function shareUrl(shareId: string): string {
  const url = new URL(import.meta.env.BASE_URL, window.location.origin);
  url.searchParams.set('d', shareId);
  return url.toString();
}
