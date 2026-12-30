interface ImportMetaEnv {
  /** Address of the backend. Leave unset for a static build. */
  readonly VITE_API_URL?: string;
  /** Supabase project URL, for sign-in in connected builds. */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase publishable key, for sign-in in connected builds. */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  /** Google tag ID (AW-...), for measuring Google Ads. Leave unset to load no tag. */
  readonly VITE_GOOGLE_TAG_ID?: string;
  /** Google Ads conversion target (AW-.../...) reported on registration. Leave unset to report none. */
  readonly VITE_GOOGLE_ADS_SIGNUP_CONVERSION?: string;
}

interface Window {
  gtag?: (...args: unknown[]) => void;
}

declare module 'virtual:font-previews' {
  import type { FontPreview } from './fonts/preview';
  const previews: Record<string, FontPreview>;
  export default previews;
}
