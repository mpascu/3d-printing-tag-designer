import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Anonymous sign-in for connected builds. Loaded only on demand, so a static
 * build never downloads `@supabase/supabase-js`. No anonymous user is created
 * until an online action asks for one via `ensureSession`.
 */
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
      detectSessionInUrl: false,
    },
  });
  return client;
}

/** Returns the current session's access token if one already exists, without creating an identity. */
export async function getAccessToken(): Promise<string | null> {
  try {
    const { data, error } = await supabase().auth.getSession();
    if (error) return null;
    return data.session?.access_token ?? null;
  } catch {
    return null;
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

/** Clears a stale local session (for example after retention cleanup) and creates a fresh anonymous one. */
export async function renewAnonymousSession(): Promise<string> {
  try {
    await supabase().auth.signOut({ scope: 'local' });
  } catch {
    // Proceed to sign in anonymously even if local sign-out had nothing to clear.
  }
  return ensureSession();
}
