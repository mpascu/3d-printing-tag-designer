import { createClient, type AuthChangeEvent, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

/**
 * Auth client for connected builds (anonymous sessions, Google OAuth, and
 * email + password). Loaded only on demand, so a static build never downloads
 * `@supabase/supabase-js`. No anonymous user is created until an online action
 * asks for one via `ensureSession`.
 */
const CLAIM_TICKET_KEY = 'tag-generator:claim-ticket:v1';

export interface AuthUser {
  id: string;
  anonymous: boolean;
  email: string | null;
  name: string | null;
  /** Profile picture from the sign-in provider (Google supplies one), if any. */
  avatarUrl: string | null;
  provider: 'google' | 'email' | null;
}

export type AuthCallbackOutcome =
  | { kind: 'none' }
  | { kind: 'identity-already-exists' }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string };

let client: SupabaseClient | null = null;
let signingIn: Promise<string> | null = null;

function supabase(): SupabaseClient {
  if (client) return client;
  const url = import.meta.env.VITE_SUPABASE_URL?.trim();
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key) {
    throw new Error('Sign-in is not configured for this build.');
  }
  client = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return client;
}

function redirectUrl(): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  return url.toString();
}

function toAuthUser(user: User | null | undefined): AuthUser | null {
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const name =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    null;
  const rawAvatar = typeof meta.avatar_url === 'string' ? meta.avatar_url : typeof meta.picture === 'string' ? meta.picture : '';
  const avatarUrl = rawAvatar.trim().startsWith('https://') ? rawAvatar.trim() : null;
  const rawProvider = user.app_metadata?.provider;
  const provider: AuthUser['provider'] =
    rawProvider === 'google' ? 'google' : rawProvider === 'email' ? 'email' : null;
  return {
    id: user.id,
    anonymous: user.is_anonymous === true,
    email: user.email ?? null,
    name,
    avatarUrl,
    provider,
  };
}

/** True when this browser already holds a Supabase session or just returned from an auth redirect/email link. */
export function hasPendingAuthState(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) return true;
    }
  } catch {
    // Ignore storage access failures.
  }
  const search = window.location.search;
  const hash = window.location.hash;
  return /(?:code|access_token|error|error_code|error_description|type=recovery|type=signup)=?/.test(`${search}&${hash}`);
}

/**
 * Checks for OAuth / email-link errors in the landing URL and strips them
 * without touching the rest of the URL. Must run before discarding the query/hash.
 */
export function inspectAuthRedirectError(): AuthCallbackOutcome {
  const url = new URL(window.location.href);
  const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
  const error = url.searchParams.get('error') ?? hashParams.get('error');
  const errorCode = url.searchParams.get('error_code') ?? hashParams.get('error_code');
  const errorDesc = url.searchParams.get('error_description') ?? hashParams.get('error_description');
  if (!error && !errorCode && !errorDesc) return { kind: 'none' };

  for (const key of ['error', 'error_code', 'error_description']) {
    url.searchParams.delete(key);
    hashParams.delete(key);
  }
  const nextHash = hashParams.toString() ? `#${hashParams.toString()}` : '';
  window.history.replaceState({}, '', `${url.pathname}${url.search}${nextHash}`);

  const combined = `${error ?? ''} ${errorCode ?? ''} ${errorDesc ?? ''}`.toLowerCase();
  if (combined.includes('identity_already_exists') || combined.includes('already linked') || combined.includes('already exists')) {
    return { kind: 'identity-already-exists' };
  }
  if (combined.includes('access_denied') || combined.includes('cancel')) {
    return { kind: 'cancelled' };
  }
  return { kind: 'error', message: errorDesc || 'Sign-in could not be completed. Please try again.' };
}

export function saveClaimTicket(ticket: string): void {
  try {
    localStorage.setItem(CLAIM_TICKET_KEY, ticket);
  } catch {
    // Storage unavailable; merge will be skipped cleanly.
  }
}

export function readClaimTicket(): string | null {
  try {
    return localStorage.getItem(CLAIM_TICKET_KEY);
  } catch {
    return null;
  }
}

export function clearClaimTicket(): void {
  try {
    localStorage.removeItem(CLAIM_TICKET_KEY);
  } catch {
    // Ignore.
  }
}

export async function getSession(): Promise<Session | null> {
  try {
    const { data, error } = await supabase().auth.getSession();
    if (error) return null;
    return data.session ?? null;
  } catch {
    return null;
  }
}

/** Returns the current session's access token if one already exists, without creating an identity. */
export async function getAccessToken(): Promise<string | null> {
  return (await getSession())?.access_token ?? null;
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  return toAuthUser((await getSession())?.user);
}

/** True when the browser currently has an active anonymous session. */
export async function isCurrentSessionAnonymous(): Promise<boolean> {
  const session = await getSession();
  return session?.user?.is_anonymous === true;
}

/** Subscribes to sign-in, token refresh, sign-out and password-recovery events. */
export function onAuthChange(listener: (event: AuthChangeEvent, user: AuthUser | null) => void): () => void {
  const { data } = supabase().auth.onAuthStateChange((event, session) => {
    listener(event, toAuthUser(session?.user));
  });
  return () => data.subscription.unsubscribe();
}

/** Refreshes the current session so updated claims (such as `is_anonymous: false` after linking) take effect immediately. */
export async function refreshSession(): Promise<AuthUser | null> {
  try {
    const { data, error } = await supabase().auth.refreshSession();
    if (error) return getCurrentUser();
    return toAuthUser(data.session?.user);
  } catch {
    return getCurrentUser();
  }
}

/**
 * Returns a valid access token, creating an anonymous identity first if the
 * browser does not have one yet. Concurrent callers share one sign-in call.
 */
export async function ensureSession(): Promise<string> {
  const existing = await getAccessToken();
  if (existing) return existing;

  if (!signingIn) {
    signingIn = (async () => {
      const { data, error } = await supabase().auth.signInAnonymously();
      if (error || !data.session?.access_token) {
        throw new Error('Could not reach the sign-in service. Please try again.');
      }
      return data.session.access_token;
    })().finally(() => {
      signingIn = null;
    });
  }
  return signingIn;
}

/** Clears a stale anonymous local session (for example after retention cleanup) and creates a fresh one. */
export async function renewAnonymousSession(): Promise<string> {
  try {
    await supabase().auth.signOut({ scope: 'local' });
  } catch {
    // Proceed even if local sign-out had nothing to clear.
  }
  return ensureSession();
}

/**
 * Starts Google sign-in via standard redirect. When currently anonymous and
 * `forceSignIn` is false, attempts `linkIdentity` first so the user id stays
 * unchanged; falls back to `signInWithOAuth` when linking fails or when
 * retrying after `identity_already_exists`.
 */
export async function signInWithGoogle(options: { forceSignIn?: boolean } = {}): Promise<void> {
  const session = await getSession();
  const redirectTo = redirectUrl();

  if (!options.forceSignIn && session?.user?.is_anonymous) {
    const { error } = await supabase().auth.linkIdentity({ provider: 'google', options: { redirectTo } });
    if (!error) return;
    const msg = error.message.toLowerCase();
    // If linking fails immediately (e.g. manual linking disabled or identity exists), fall through to OAuth sign-in.
    if (!msg.includes('already') && !msg.includes('manual linking')) {
      throw new Error(error.message || 'Could not start Google sign-in. Please try again.');
    }
  }

  const { error } = await supabase().auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
  if (error) {
    throw new Error(error.message || 'Could not start Google sign-in. Please try again.');
  }
}

/** Registers a new email + password account. Returns whether email confirmation is required before signing in. */
export async function registerWithEmail(email: string, password: string): Promise<{ needsConfirmation: boolean; user: AuthUser | null }> {
  const { data, error } = await supabase().auth.signUp({
    email: email.trim(),
    password,
    options: { emailRedirectTo: redirectUrl() },
  });
  if (error) {
    throw new Error(friendlyAuthError(error.message, 'Could not create your account. Please try again.'));
  }
  const user = toAuthUser(data.user);
  return { needsConfirmation: !data.session, user };
}

/** Signs in with an existing verified email + password account. */
export async function signInWithEmail(email: string, password: string): Promise<AuthUser> {
  const { data, error } = await supabase().auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error || !data.user) {
    throw new Error(friendlyAuthError(error?.message, 'Incorrect email or password.'));
  }
  return toAuthUser(data.user)!;
}

/** Sends a password-reset email via Resend SMTP. */
export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await supabase().auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectUrl() });
  if (error) {
    throw new Error(friendlyAuthError(error.message, 'Could not send a reset email right now. Please try again.'));
  }
}

/** Updates the password during a PASSWORD_RECOVERY session. */
export async function updatePassword(password: string): Promise<AuthUser | null> {
  const { data, error } = await supabase().auth.updateUser({ password });
  if (error) {
    throw new Error(friendlyAuthError(error.message, 'Could not update your password. Please try again.'));
  }
  return toAuthUser(data.user);
}

/** Signs out locally and clears any pending claim ticket. */
export async function signOut(): Promise<void> {
  clearClaimTicket();
  try {
    await supabase().auth.signOut({ scope: 'local' });
  } catch {
    // Ignore errors when signing out locally.
  }
}

function friendlyAuthError(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  if (lower.includes('invalid login credentials')) return 'Incorrect email or password.';
  if (lower.includes('email not confirmed')) return 'Please verify your email address first. Check your inbox for the confirmation link.';
  if (lower.includes('already registered') || lower.includes('already exists')) return 'An account with this email already exists. Try signing in instead.';
  if (lower.includes('password') && lower.includes('least')) return 'Password must be at least 8 characters.';
  if (lower.includes('rate limit') || lower.includes('too many')) return 'Too many attempts. Please wait a moment and try again.';
  return raw;
}
