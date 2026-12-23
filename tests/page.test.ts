import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '../src/i18n/languages';
import { localizePage, pageTitle, type PageCopy } from '../src/i18n/page';

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="description" content="Design tags in your browser." />
    <meta name="application-name" content="Tag Generator" />
    <title>3D Tag Designer</title>
    <script type="module" crossorigin src="/assets/index-abc.js"></script>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;
const GERMAN: PageCopy = { id: 'de', name: '3D Tag Designer', title: 'Schilder für den 3D-Druck gestalten', description: 'Schilder im Browser gestalten.' };
const SITE = 'https://3dtag.app';
const links = (html: string, rel: string) => [...html.matchAll(new RegExp(`<link rel="${rel}"[^>]*>`, 'g'))].map((m) => m[0]);

describe('a page for one language', () => {
  it('joins the product name and the title', () => {
    expect(pageTitle(GERMAN)).toBe('3D Tag Designer – Schilder für den 3D-Druck gestalten');
  });
  it('carries the language, title and description', () => {
    const html = localizePage(PAGE, GERMAN, SITE);
    expect(html).toContain('<html lang="de">');
    expect(html).toContain('<title>3D Tag Designer – Schilder für den 3D-Druck gestalten</title>');
    expect(html).toContain('<meta name="description" content="Schilder im Browser gestalten." />');
    // Everything else is as it was.
    expect(html).toContain('<meta name="application-name" content="Tag Generator" />');
    expect(html).toContain('<script type="module" crossorigin src="/assets/index-abc.js"></script>');
    expect(html).toContain('<div id="root"></div>');
  });
  it('names its own address and every other language', () => {
    const html = localizePage(PAGE, GERMAN, SITE);
    expect(links(html, 'canonical')).toEqual(['<link rel="canonical" href="https://3dtag.app/de/" />']);
    const alternates = links(html, 'alternate');
    expect(alternates).toHaveLength(LANGUAGES.length + 1);
    expect(alternates).toContain('<link rel="alternate" hreflang="en" href="https://3dtag.app/" />');
    expect(alternates).toContain('<link rel="alternate" hreflang="de" href="https://3dtag.app/de/" />');
    expect(alternates).toContain('<link rel="alternate" hreflang="pt-BR" href="https://3dtag.app/pt-br/" />');
    expect(alternates).toContain('<link rel="alternate" hreflang="x-default" href="https://3dtag.app/" />');
    expect(html.indexOf('rel="alternate"')).toBeLessThan(html.indexOf('</head>'));
  });
  it('gives English the root address', () => {
    const html = localizePage(PAGE, { ...GERMAN, id: 'en' }, `${SITE}/`);
    expect(html).toContain('<html lang="en">');
    expect(links(html, 'canonical')).toEqual(['<link rel="canonical" href="https://3dtag.app/" />']);
  });
  it('follows a site that is not served from the root', () => {
    const html = localizePage(PAGE, GERMAN, 'https://example.org', '/tags/');
    expect(links(html, 'canonical')).toEqual(['<link rel="canonical" href="https://example.org/tags/de/" />']);
    expect(links(html, 'alternate')).toContain('<link rel="alternate" hreflang="x-default" href="https://example.org/tags/" />');
  });
  it('names the addresses of the page it is, in every language', () => {
    const html = localizePage(PAGE, GERMAN, SITE, '/', 'privacy');
    expect(links(html, 'canonical')).toEqual(['<link rel="canonical" href="https://3dtag.app/de/privacy/" />']);
    const alternates = links(html, 'alternate');
    expect(alternates).toHaveLength(LANGUAGES.length + 1);
    expect(alternates).toContain('<link rel="alternate" hreflang="en" href="https://3dtag.app/privacy/" />');
    expect(alternates).toContain('<link rel="alternate" hreflang="pt-BR" href="https://3dtag.app/pt-br/privacy/" />');
    expect(alternates).toContain('<link rel="alternate" hreflang="x-default" href="https://3dtag.app/privacy/" />');
    // The app's page can be turned into the privacy page's: this is how the build makes it.
    expect(localizePage(localizePage(PAGE, GERMAN, SITE), GERMAN, SITE, '/', 'privacy')).toBe(html);
  });
  it('leaves the links out when the site has no address of its own', () => {
    const html = localizePage(PAGE, GERMAN, null);
    expect(html).toContain('<html lang="de">');
    expect(links(html, 'canonical')).toEqual([]);
    expect(links(html, 'alternate')).toEqual([]);
  });
  it('can be applied to its own result', () => {
    const once = localizePage(PAGE, GERMAN, SITE);
    expect(localizePage(once, GERMAN, SITE)).toBe(once);
    // A page made for one language can be turned into another's: this is how the build makes them.
    const french: PageCopy = { ...GERMAN, id: 'fr', title: 'Titre', description: 'Description' };
    expect(localizePage(once, french, SITE)).toBe(localizePage(PAGE, french, SITE));
  });
  it('escapes what it writes into the page', () => {
    const html = localizePage(PAGE, { ...GERMAN, title: 'Tags & <labels>', description: 'Say "hello" & print <it>' }, SITE);
    expect(html).toContain('<title>3D Tag Designer – Tags &amp; &lt;labels&gt;</title>');
    expect(html).toContain('<meta name="description" content="Say &quot;hello&quot; &amp; print &lt;it&gt;" />');
  });
  it('copes with text that looks like a replacement pattern', () => {
    const html = localizePage(PAGE, { ...GERMAN, title: 'Costs $1 & $& more' }, null);
    expect(html).toContain('<title>3D Tag Designer – Costs $1 &amp; $&amp; more</title>');
  });
});
