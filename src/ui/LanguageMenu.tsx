import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import posthog from 'posthog-js';
import { currentLanguage, currentPage, setLanguage } from '../i18n';
import { LANGUAGES, pathForLanguage, type LanguageId } from '../i18n/languages';

/**
 * The language menu in the top bar. Each language is listed under its own
 * name and is a real link to its own address, so it can be opened in a new
 * tab, copied, or followed by a search engine. An ordinary click switches in
 * place instead: nothing reloads and the design stays as it is. On a page
 * beside the app, the links are to that page in each language.
 */
export function LanguageMenu() {
  const { t } = useTranslation();
  const posthogEnabled = Boolean(import.meta.env.VITE_POSTHOG_KEY && import.meta.env.VITE_POSTHOG_HOST);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const active = currentLanguage();

  useEffect(() => {
    if (!open) return;
    // Start on the language in use, so the arrow keys move from there.
    menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const onPointerDown = (e: globalThis.MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      return;
    }
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    if (items.length === 0) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    items[(to + items.length) % items.length].focus();
  };

  const onPick = (e: MouseEvent<HTMLAnchorElement>, id: LanguageId) => {
    // A click meant for a new tab or window is the browser's to handle: the link goes to the language's own address.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    close();
    const address = e.currentTarget.href;
    void setLanguage(id, { remember: true }).then((now) => {
      if (now === id) {
        if (posthogEnabled && now !== active) posthog.capture('language_changed', { from: active, to: now });
      } else if (navigator.onLine) {
        // The language's file could not be fetched, which is what happens to a page left open across a new release.
        // Going to the language's own address loads the app afresh, with the files that exist now.
        window.location.assign(address);
      }
    });
  };

  return (
    <div className="lang-menu-wrap" ref={wrapRef} onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        className="ghost icon-only"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('language.menuLabel')}
        title={t('language.menuLabel')}
        onClick={() => setOpen((was) => !was)}
      >
        <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="6.5" />
          <path d="M1.5 8h13M8 1.5c2.2 2 2.2 11 0 13M8 1.5c-2.2 2-2.2 11 0 13" />
        </svg>
      </button>
      {open && (
        <div className="lang-menu" role="menu" aria-label={t('language.menuLabel')} ref={menuRef}>
          {LANGUAGES.map((language) => (
            <a
              key={language.id}
              role="menuitemradio"
              aria-checked={language.id === active}
              className={language.id === active ? 'active' : ''}
              href={pathForLanguage(language.id, import.meta.env.BASE_URL, currentPage())}
              lang={language.id}
              hrefLang={language.id}
              onClick={(e) => onPick(e, language.id)}
            >
              <span>{language.name}</span>
              {language.id === active && (
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M3.5 8.5l3 3 6-6.5" />
                </svg>
              )}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
