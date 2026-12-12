interface ImportMetaEnv {
  /** Address of the backend. Leave unset for a static build. */
  readonly VITE_API_URL?: string;
  /** Supabase project URL, for sign-in in connected builds. */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase publishable key, for sign-in in connected builds. */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}
