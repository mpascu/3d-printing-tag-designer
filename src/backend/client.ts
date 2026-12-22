import type { DesignColours, DesignDocument } from '../model/document';
import type { LabelSpec } from '../model/spec';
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
}

/** Generates a 2D SVG shape from a short prompt via the backend. */
export function generateArtwork(prompt: string, choices: GenerateChoices): Promise<{ artwork: GeneratedArtwork; quota: QuotaStatus }> {
  return request<{ artwork: GeneratedArtwork; quota: QuotaStatus }>('/api/artworks/generate', {
    method: 'POST',
    body: { prompt, style: choices.style, textRoom: choices.textRoom },
    auth: true,
    fallback: 'errors.generate',
  });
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
