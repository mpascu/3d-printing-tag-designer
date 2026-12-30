/**
 * The languages the interface comes in, and the rules for picking one. Plain
 * data and pure functions with no imports, so the build script and the tests
 * can use it as well as the app.
 *
 * Each language has its own address: English at the root, every other one in
 * a folder named by its slug. A page beside the app is a folder inside that.
 * `name` is the language's own name for itself, which is what the language
 * menu shows.
 */
export interface Language {
  id: string;
  /** The folder the language is served from. Empty for English, which is at the root. */
  slug: string;
  name: string;
}

export const LANGUAGES = [
  { id: 'en', slug: '', name: 'English' },
  { id: 'ca', slug: 'ca', name: 'Català' },
  { id: 'cs', slug: 'cs', name: 'Čeština' },
  { id: 'de', slug: 'de', name: 'Deutsch' },
  { id: 'es', slug: 'es', name: 'Español' },
  { id: 'fr', slug: 'fr', name: 'Français' },
  { id: 'it', slug: 'it', name: 'Italiano' },
  { id: 'hu', slug: 'hu', name: 'Magyar' },
  { id: 'nl', slug: 'nl', name: 'Nederlands' },
  { id: 'nb', slug: 'no', name: 'Norsk bokmål' },
  { id: 'pl', slug: 'pl', name: 'Polski' },
  { id: 'pt-BR', slug: 'pt-br', name: 'Português (Brasil)' },
  { id: 'sv', slug: 'sv', name: 'Svenska' },
  { id: 'tr', slug: 'tr', name: 'Türkçe' },
  { id: 'ru', slug: 'ru', name: 'Русский' },
  { id: 'uk', slug: 'uk', name: 'Українська' },
] as const satisfies readonly Language[];

export type LanguageId = (typeof LANGUAGES)[number]['id'];

export const DEFAULT_LANGUAGE: LanguageId = 'en';

export function isLanguageId(value: unknown): value is LanguageId {
  return typeof value === 'string' && LANGUAGES.some((l) => l.id === value);
}

/** Base languages a browser may ask for under another name than the app's: Norwegian is `no`, `nb` or `nn`. */
const SAME_AS: Record<string, string> = { no: 'nb', nn: 'nb' };

/**
 * The first of the given language tags (most wanted first, as a browser lists
 * them) that the app has: the tag itself, or failing that its base language,
 * so `pt-PT` gets `pt-BR` and `es-MX` gets `es`. Case is ignored.
 */
export function matchLanguage(tags: readonly string[]): LanguageId | null {
  for (const tag of tags) {
    const wanted = tag.trim().toLowerCase();
    if (!wanted) continue;
    const exact = LANGUAGES.find((l) => l.id.toLowerCase() === wanted);
    if (exact) return exact.id;
    const base = wanted.split('-')[0];
    const related = LANGUAGES.find((l) => l.id.toLowerCase().split('-')[0] === (SAME_AS[base] ?? base));
    if (related) return related.id;
  }
  return null;
}

/**
 * The pages of the site. The first is the site's own address; any other is a
 * folder inside each language's own: `/gallery/`, `/de/gallery/`. A build with
 * no backend has only the first, which is then the Workshop, and the privacy
 * page: the ones marked `connected` are not made.
 */
export const PAGES = [
  { id: 'app', slug: '' },
  { id: 'gallery', slug: 'gallery', connected: true },
  { id: 'create', slug: 'ai-creator', connected: true },
  { id: 'workshop', slug: 'workshop', connected: true },
  { id: 'privacy', slug: 'privacy' },
] as const satisfies readonly { id: string; slug: string; connected?: true }[];

export type PageId = (typeof PAGES)[number]['id'];

/** The folders an address names, in lower case, with the folder the site is served from left off. */
function folders(pathname: string, base: string): string[] {
  const rest = pathname.startsWith(base) ? pathname.slice(base.length) : pathname.replace(/^\/+/, '');
  return rest.toLowerCase().split('/');
}

/** The language an address names by its first folder, or null when it names none (the root is English). */
export function languageFromPath(pathname: string, base = '/'): LanguageId | null {
  const segment = folders(pathname, base)[0];
  if (!segment) return null;
  return LANGUAGES.find((l) => l.slug === segment)?.id ?? null;
}

/** The page an address names by the folder after its language's, which is the first folder for English. */
export function pageFromPath(pathname: string, base = '/'): PageId {
  const [first, second] = folders(pathname, base);
  const segment = LANGUAGES.some((l) => l.slug && l.slug === first) ? second : first;
  return PAGES.find((p) => p.slug && p.slug === segment)?.id ?? 'app';
}

export function pathForLanguage(id: LanguageId, base = '/', page: PageId = 'app'): string {
  const language = LANGUAGES.find((l) => l.id === id)?.slug ?? '';
  const folder = PAGES.find((p) => p.id === page)?.slug ?? '';
  return `${base}${language ? `${language}/` : ''}${folder ? `${folder}/` : ''}`;
}

/**
 * Which language to show: the one the address names, else the one the visitor
 * chose before, else the first of the browser's languages the app has, else
 * English. A saved choice that is not one of the languages is ignored.
 */
export function resolveLanguage(input: { pathname: string; base?: string; saved: string | null; browser: readonly string[] }): LanguageId {
  return (
    languageFromPath(input.pathname, input.base) ??
    (isLanguageId(input.saved) ? input.saved : null) ??
    matchLanguage(input.browser) ??
    DEFAULT_LANGUAGE
  );
}

/**
 * The address to move to so that it names the given language, on the same
 * page and with the query string and hash kept (a share link or a sign-in
 * return carries both), or null when the address is already that language's.
 */
export function addressFor(id: LanguageId, location: { pathname: string; search: string; hash: string }, base = '/'): string | null {
  const target = pathForLanguage(id, base, pageFromPath(location.pathname, base));
  if (location.pathname === target) return null;
  return `${target}${location.search}${location.hash}`;
}
