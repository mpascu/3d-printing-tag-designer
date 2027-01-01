import { useSyncExternalStore } from 'react';
import { trackPage } from '../analytics';
import { connected } from '../backend/mode';
import { currentLanguage, pageChanged } from '../i18n';
import { pageFromPath, pathForLanguage, type PageId } from '../i18n/languages';

/**
 * Moving between the pages of the site without loading it again, so that the
 * open tag and a conversation with the AI Creator are still there. Every page
 * has a real address, and every link is a real link: this only takes over an
 * ordinary click.
 */
export type SitePage = Exclude<PageId, 'privacy'>;

const listeners = new Set<() => void>();
const announce = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
};

/** The page an address shows. A build with no backend is the Workshop and nothing else. */
export function pageAt(pathname: string, withBackend = connected, base = import.meta.env.BASE_URL): SitePage {
  if (!withBackend) return 'workshop';
  const page = pageFromPath(pathname, base);
  return page === 'privacy' ? 'app' : page;
}

export const usePage = (): SitePage => useSyncExternalStore(subscribe, () => pageAt(window.location.pathname));

/** One value from the address's query, such as the design that is open in the gallery. */
export const useQuery = (name: string): string | null => useSyncExternalStore(subscribe, () => new URLSearchParams(window.location.search).get(name));

export function hrefOf(page: SitePage, query?: Record<string, string>): string {
  const search = query ? `?${new URLSearchParams(query)}` : '';
  // The Workshop of a build with no backend is at the site's own address.
  return pathForLanguage(currentLanguage(), import.meta.env.BASE_URL, connected ? page : 'app') + search;
}

/** The page on screen, to tell when the back button leads to another. */
let shown = typeof window === 'undefined' ? null : pageAt(window.location.pathname);

export function goTo(page: SitePage, options: { query?: Record<string, string>; replace?: boolean } = {}): void {
  const from = pageAt(window.location.pathname);
  const href = hrefOf(page, options.query);
  if (options.replace) window.history.replaceState(null, '', href);
  else if (href !== window.location.pathname + window.location.search) window.history.pushState(null, '', href);
  shown = page;
  if (from !== page) {
    pageChanged();
    window.scrollTo(0, 0);
    trackPage();
  }
  announce();
}

// The back button changes the page as well, and the tab's title with it.
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    pageChanged();
    const page = pageAt(window.location.pathname);
    if (page !== shown) trackPage();
    shown = page;
  });
}

/**
 * Links to a shared design are to the site's own address, from when the editor
 * was there. They lead to the Workshop, before anything else is drawn.
 */
export function settleAddress(): void {
  if (!connected || pageAt(window.location.pathname) !== 'app' || !new URLSearchParams(window.location.search).has('d')) return;
  window.history.replaceState(null, '', hrefOf('workshop') + window.location.search);
  shown = 'workshop';
  pageChanged();
}

/** For a link to a page: goes there in place on an ordinary click, and leaves any other to the browser. */
export function onLink(page: SitePage, query?: Record<string, string>) {
  return {
    href: hrefOf(page, query),
    onClick(e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; preventDefault(): void }) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      goTo(page, { query });
    },
  };
}
