import type { DesignColours, DesignDocument } from '../model/document';
import type { LabelSpec } from '../model/spec';
import type { ArtworkRecord } from '../shapes/artwork';
import type { LibraryShapeRecord } from '../shapes/libraryCache';
import { ensureSession, getAccessToken, isCurrentSessionAnonymous, renewAnonymousSession } from './auth';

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

function networkError(fallback: string): ApiError {
  return new ApiError(fallback, 'network', 0);
}

async function parseError(response: Response, fallback: string): Promise<ApiError> {
  try {
    const body = (await response.json()) as { error?: unknown; message?: unknown; resetAt?: unknown };
    if (typeof body.message === 'string' && body.message.trim()) {
      return new ApiError(
        body.message,
        typeof body.error === 'string' ? body.error : 'api-error',
        response.status,
        typeof body.resetAt === 'string' ? body.resetAt : undefined,
      );
    }
  } catch {
    // Non-JSON response, such as a proxy error page.
  }
  return new ApiError(fallback, 'api-error', response.status);
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean; fallback?: string } = {},
): Promise<T> {
  const api = baseUrl();
  if (!api) throw networkError('No backend is configured.');
  const fallback = options.fallback ?? 'Could not reach the server. Please try again.';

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
      throw networkError(fallback);
    }
  };

  let token: string | null = null;
  if (options.auth) {
    try {
      token = await ensureSession();
    } catch (err) {
      throw networkError(err instanceof Error ? err.message : fallback);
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
    fallback: 'Could not load your saved designs. Please try again.',
  });
  return data.designs;
}

export function getDesign(id: string): Promise<SavedDesign> {
  return request<SavedDesign>(`/api/designs/${encodeURIComponent(id)}`, {
    auth: true,
    fallback: 'Could not open this design. Please try again.',
  });
}

export function saveDesign(document: DesignDocument, id: string | null): Promise<SavedDesign> {
  if (id) {
    return request<SavedDesign>(`/api/designs/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: document,
      auth: true,
      fallback: 'The design could not be saved. Please try again.',
    });
  }
  return request<SavedDesign>('/api/designs', {
    method: 'POST',
    body: document,
    auth: true,
    fallback: 'The design could not be saved. Please try again.',
  });
}

export function renameDesign(id: string, name: string): Promise<SavedDesign> {
  return request<SavedDesign>(`/api/designs/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: { name },
    auth: true,
    fallback: 'Could not rename this design. Please try again.',
  });
}

export function deleteDesign(id: string): Promise<void> {
  return request<void>(`/api/designs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    auth: true,
    fallback: 'Could not delete this design. Please try again.',
  });
}

export async function shareDesign(id: string): Promise<string> {
  const data = await request<{ shareId: string }>(`/api/designs/${encodeURIComponent(id)}/share`, {
    method: 'POST',
    auth: true,
    fallback: 'Could not create a share link. Please try again.',
  });
  return data.shareId;
}

export function unshareDesign(id: string): Promise<void> {
  return request<void>(`/api/designs/${encodeURIComponent(id)}/share`, {
    method: 'DELETE',
    auth: true,
    fallback: 'Could not stop sharing this design. Please try again.',
  });
}

/** Loads a shared design by its link identifier, with no identity required. */
export async function getSharedDesign(shareId: string): Promise<DesignDocument> {
  const data = await request<{ document: DesignDocument }>(`/api/shared/${encodeURIComponent(shareId)}`, {
    auth: false,
    fallback: 'Could not load this shared design. Please try again.',
  });
  return data.document;
}

/** Requests a 1-hour merge ticket for the current anonymous session. */
export async function createClaimTicket(): Promise<string> {
  const data = await request<{ ticket: string }>('/api/account/claim-ticket', {
    method: 'POST',
    auth: true,
    fallback: 'Could not prepare your saved designs for sign-in.',
  });
  return data.ticket;
}

/** Merges an anonymous session's saved designs and artwork into the currently signed-in account. */
export function claimAccount(ticket: string): Promise<{ claimedDesigns: number }> {
  return request<{ claimedDesigns: number }>('/api/account/claim', {
    method: 'POST',
    body: { ticket },
    auth: true,
    fallback: 'Could not merge your previously saved designs.',
  });
}

/** Permanently deletes the signed-in user's account and all of their saved designs, artwork and share links. */
export function deleteAccount(): Promise<void> {
  return request<void>('/api/account', {
    method: 'DELETE',
    auth: true,
    fallback: 'Could not delete your account. Please try again.',
  });
}

/** Reads the current day's AI generation allowance without creating an anonymous session. */
export async function getQuota(): Promise<QuotaStatus> {
  const token = await getAccessToken();
  const api = baseUrl();
  if (!api) throw networkError('No backend is configured.');
  let response: Response;
  try {
    response = await fetch(`${api}/api/quota`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  } catch {
    throw networkError('Could not reach the server to check generation availability.');
  }
  if (!response.ok) throw await parseError(response, 'Could not check generation availability.');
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
    fallback: 'Could not generate a shape right now. Please try again.',
  });
}

/** Lists the user's kept AI shapes if this browser already has an identity; returns empty without creating one. */
export async function listKeptArtworks(): Promise<GeneratedArtwork[]> {
  const existing = await getAccessToken();
  if (!existing) return [];
  const data = await request<{ artworks: GeneratedArtwork[] }>('/api/artworks', {
    auth: true,
    fallback: 'Could not load your saved AI shapes.',
  });
  return data.artworks;
}

/** Lists all historic generated AI shapes for this user if this browser already has an identity. */
export async function listGeneratedArtworks(): Promise<GeneratedArtwork[]> {
  const existing = await getAccessToken();
  if (!existing) return [];
  const data = await request<{ artworks: GeneratedArtwork[] }>('/api/artworks?all=true', {
    auth: true,
    fallback: 'Could not load your generated AI shapes.',
  });
  return data.artworks;
}

export async function keepGeneratedArtwork(id: string): Promise<GeneratedArtwork> {
  const data = await request<{ artwork: GeneratedArtwork }>(`/api/artworks/${encodeURIComponent(id)}/keep`, {
    method: 'POST',
    auth: true,
    fallback: 'Could not save this AI shape. Please try again.',
  });
  return data.artwork;
}

export async function unkeepGeneratedArtwork(id: string): Promise<GeneratedArtwork> {
  const data = await request<{ artwork: GeneratedArtwork }>(`/api/artworks/${encodeURIComponent(id)}/keep`, {
    method: 'DELETE',
    auth: true,
    fallback: 'Could not remove this AI shape. Please try again.',
  });
  return data.artwork;
}

export function deleteGeneratedArtwork(id: string): Promise<void> {
  return request<void>(`/api/artworks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    auth: true,
    fallback: 'Could not delete this generated shape. Please try again.',
  });
}

/** Fetches published library shapes from the backend with no identity required. */
export async function getPublicLibrary(): Promise<LibraryShapeRecord[]> {
  const data = await request<{ shapes: LibraryShapeRecord[] }>('/api/library', {
    auth: false,
    fallback: 'Could not load library shapes.',
  });
  return data.shapes;
}

export function shareUrl(shareId: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('d', shareId);
  return url.toString();
}
