import { create } from 'zustand';
import { track } from '../analytics';
import type { AuthUser } from '../backend/auth';
import type { SitePage } from './route';

/**
 * Who is signed in, for every page to see. `AccountControls` keeps it up to
 * date; it is loaded in connected builds only, and in any other nobody ever is.
 */
export type AuthModalMode = 'signin' | 'signup' | 'forgot' | 'reset';

interface AccountState {
  user: AuthUser | null;
  /** The name they publish under: null while they have none, undefined while it is not known. */
  username: string | null | undefined;
  /** Whoever has just signed in is asked for a username, if they have none. */
  naming: boolean;
  /** The sign-in pop-up. */
  modal: AuthModalMode | null;
  /** What the visitor was about to do when they were asked to sign in. */
  then: 'publish' | null;
  /** The publishing form is open. */
  publishing: boolean;
  /** Goes up when what is stored for the user may have changed, such as after a sign-in brought designs along. */
  revision: number;
}

export const useAccount = create<AccountState>()(() => ({ user: null, username: undefined, naming: false, modal: null, then: null, publishing: false, revision: 0 }));

export const isSignedIn = (s: AccountState): boolean => s.user !== null && !s.user.anonymous;
export const askToSignIn = (then: AccountState['then'] = null): void => useAccount.setState({ modal: 'signin', then });
/** Opens the publishing form, by way of signing in for someone who has not. */
export function startPublishing(): void {
  const signedIn = isSignedIn(useAccount.getState());
  track('publish_started', { signed_in: signedIn });
  if (signedIn) useAccount.setState({ publishing: true });
  else askToSignIn('publish');
}

/** The sign-in service always comes back to the site's own address, so where the visitor was is remembered for the trip. */
const RETURN_KEY = 'tag-generator:return:v1';
export interface ReturnTrip {
  page: SitePage;
  then: AccountState['then'];
}
export function rememberTrip(trip: ReturnTrip): void {
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify(trip));
  } catch {
    // They come back to the first page.
  }
}
export function takeTrip(): ReturnTrip | null {
  try {
    const saved = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    const trip = JSON.parse(saved ?? 'null') as Partial<ReturnTrip> | null;
    const page = (['app', 'gallery', 'create', 'workshop'] as const).find((p) => p === trip?.page);
    return page ? { page, then: trip?.then === 'publish' ? 'publish' : null } : null;
  } catch {
    return null;
  }
}
