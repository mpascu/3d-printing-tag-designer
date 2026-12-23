// The build script loads this file directly, which needs the extension spelled out.
import { LANGUAGES, pathForLanguage, type LanguageId, type PageId } from './languages.ts';

/**
 * Rewrites the app's HTML page for one language, so that each language can be
 * served from an address of its own and a search engine can tell them apart.
 * Pure text in, text out: the build runs it once per language, and nothing
 * here needs a browser.
 */
export interface PageCopy {
  id: LanguageId;
  /** The product name, which is the same in every language. */
  name: string;
  /** What the page is, in the words people search with: for the app, what the product is. Follows the name in the tab title. */
  title: string;
  description: string;
}

export function pageTitle(copy: Pick<PageCopy, 'name' | 'title'>): string {
  return `${copy.name} – ${copy.title}`;
}

const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/**
 * The page with its language, tab title and description set to `copy`. When
 * the site's own address is known, the page also names that address as the one
 * true address of this language and lists every other language's, which is
 * what tells a search engine they are the same page in different languages.
 * Links of that kind already in the page are replaced, so the result of one
 * language can be turned into another's. `pageId` says which of the
 * site's pages this is: its addresses are the ones named.
 */
export function localizePage(html: string, copy: PageCopy, siteUrl: string | null, base = '/', pageId: PageId = 'app'): string {
  // Functions as replacements, so that a "$" in the text is not read as a pattern.
  let page = html
    .replace(/<html\b([^>]*?)\s+lang="[^"]*"/, (_, rest: string) => `<html${rest} lang="${copy.id}"`)
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(pageTitle(copy))}</title>`)
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, () => `<meta name="description" content="${escapeHtml(copy.description)}" />`)
    .replace(/[ \t]*<link rel="(?:canonical|alternate)"[^>]*>\n?/g, '');
  if (siteUrl === null) return page;

  const origin = siteUrl.replace(/\/+$/, '');
  const address = (id: LanguageId) => `${origin}${pathForLanguage(id, base, pageId)}`;
  const tags = [
    `<link rel="canonical" href="${address(copy.id)}" />`,
    ...LANGUAGES.map((l) => `<link rel="alternate" hreflang="${l.id}" href="${address(l.id)}" />`),
    // What to show someone whose language is none of these.
    `<link rel="alternate" hreflang="x-default" href="${address('en')}" />`,
  ];
  page = page.replace('</head>', () => `${tags.map((tag) => `  ${tag}\n`).join('  ')}  </head>`);
  return page;
}
