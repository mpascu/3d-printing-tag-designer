import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
import { connected } from '../backend/mode';
import { brand, logoDataUri } from '../brand';
import { usePalette } from '../state/palette';
import { onLink, type SitePage } from '../state/route';
import { useStore } from '../state/store';
import { useDesktop, useTour } from '../state/tour';
import { LanguageMenu } from './LanguageMenu';

/** Signing in and the account menu. Static builds leave them out. */
const AccountControls = import.meta.env.VITE_API_URL ? lazy(() => import('./AccountControls')) : null;
const NAV: Exclude<SitePage, 'app'>[] = ['gallery', 'create', 'workshop'];

/** The bar across the top of every page. A build with no backend has one page, so it has no links to others. */
export function SiteHeader({ page }: { page: SitePage }) {
  const { t } = useTranslation();
  const theme = useStore((s) => s.theme);
  // Fixed outside development, where the palette tool can change it live.
  const palette = usePalette((s) => s.palette);
  const { toggleTheme } = useStore.getState();
  const desktop = useDesktop();
  const dark = theme === 'dark';

  return (
    <header className="topbar site-bar">
      <a className="brandmark" aria-label={connected ? t('nav.home') : undefined} {...onLink('app')}>
        <img className="logo" src={logoDataUri(palette[theme])} alt="" width={40} height={40} />
        <span className="brand-name">{brand.name}</span>
      </a>
      {connected && (
        <nav className="site-nav" aria-label={t('nav.label')}>
          {NAV.map((to) => (
            <a key={to} aria-current={page === to ? 'page' : undefined} {...onLink(to)}>
              {t(`nav.${to}`)}
            </a>
          ))}
        </nav>
      )}
      <div className="topbar-actions">
        {desktop && page === 'workshop' && (
          <button
            type="button"
            className="ghost icon-only"
            onClick={() => {
              useTour.getState().start('help_button');
              track('tour_started', { trigger: 'help_button' });
            }}
            aria-label={t('tour.replay')}
            title={t('tour.replay')}
          >
            <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="8" cy="8" r="6.5" />
              <path d="M6.2 6.2a1.9 1.9 0 1 1 2.6 1.9c-.5.2-.8.6-.8 1.2" />
              <path d="M8 11.4v.1" />
            </svg>
          </button>
        )}
        <LanguageMenu />
        <button
          type="button"
          className="ghost icon-only"
          onClick={() => {
            toggleTheme();
            track('theme_changed', { theme: dark ? 'light' : 'dark' });
          }}
          aria-pressed={dark}
          aria-label={dark ? t('topbar.switchToLight') : t('topbar.switchToDark')}
          title={dark ? t('topbar.lightMode') : t('topbar.darkMode')}
        >
          <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
            {dark ? (
              <>
                <circle cx="8" cy="8" r="3" />
                <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.06 1.06M11.54 11.54l1.06 1.06M12.6 3.4l-1.06 1.06M4.46 11.54L3.4 12.6" />
              </>
            ) : (
              <path d="M13.5 9.8A5.5 5.5 0 0 1 6.2 2.5a5.5 5.5 0 1 0 7.3 7.3Z" />
            )}
          </svg>
        </button>
        {AccountControls && (
          <Suspense fallback={null}>
            <AccountControls />
          </Suspense>
        )}
      </div>
    </header>
  );
}
