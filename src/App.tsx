import { lazy, Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { track, trackPreview } from './analytics';
import { brand, logoDataUri } from './brand';
import { triangleCount } from './export/stl';
import { currentLanguage } from './i18n';
import { formatNumber } from './i18n/format';
import { pathForLanguage } from './i18n/languages';
import { usePreview } from './state/hooks';
import { usePalette } from './state/palette';
import { useStore } from './state/store';
import { shouldOfferTour, useDesktop, useTour, type TourTrigger } from './state/tour';
import { useView } from './state/view';
import { ColourPickers } from './ui/ColourPickers';
import { ExportBar } from './ui/ExportBar';
import { LanguageMenu } from './ui/LanguageMenu';
import { BackPanel, ExtrasPanel, ShapePanel, TextPanel } from './ui/panels';
import { partColour } from './viewer/palette';
import { Viewer } from './viewer/Viewer';

/** A floating window for trying palette colours out. Development only: a production build leaves it out. */
const PaletteTool = import.meta.env.DEV ? lazy(() => import('./dev/PaletteTool')) : null;
/** Connected-mode controls (Save, My designs, share links). Static builds leave them out. */
const CloudControls = import.meta.env.VITE_API_URL ? lazy(() => import('./ui/CloudControls')) : null;
/** The tour of the app. Fetched when it opens, which for most visits is never. */
const Tour = lazy(() => import('./ui/Tour'));
/** How long a first-time visitor looks at the app as it is before the tour offers itself. */
const TOUR_DELAY_MS = 700;

export function App() {
  const { t } = useTranslation();
  const mm = (v: number) => formatNumber(v, { maximumFractionDigits: 1 });
  const theme = useStore((s) => s.theme);
  // Fixed outside development, where the palette tool can change it live.
  const palette = usePalette((s) => s.palette);
  const themePalette = palette[theme];
  const colours = useStore((s) => s.colours);
  const shapeId = useStore((s) => s.spec.shape.id);
  const notice = useStore((s) => s.notice);
  const { toggleTheme, setNotice } = useStore.getState();
  const preview = usePreview();
  // Engraved tags are a single part, so there is no text colour to pick. While a font is on its
  // way the model has no text yet: the swatch keeps its place instead of dropping out and coming back.
  const engraved = useStore((s) => s.spec.text.mode === 'engraved');
  const showTextColour = preview.model.bodies.some((body) => body.name === 'text') || (preview.font.loading && !engraved);
  const side = useView((s) => s.side);
  const desktop = useDesktop();
  const tourOpen = useTour((s) => s.open);
  const startTour = (trigger: TourTrigger) => {
    useTour.getState().start(trigger);
    track('tour_started', { trigger });
  };

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // A first visit on a desktop opens with the tour, once the app itself has been seen.
  useEffect(() => {
    if (!shouldOfferTour()) return;
    const timer = setTimeout(() => {
      // A dialog that opened on arrival, such as one to set a new password, has the visitor's attention first.
      if (shouldOfferTour() && !document.querySelector('.modal-backdrop')) startTour('first_visit');
    }, TOUR_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brandmark">
          <img className="logo" src={logoDataUri(themePalette)} alt="" width={40} height={40} />
          <div>
            <h1>{brand.name}</h1>
            <p className="tagline">{t('brand.tagline')}</p>
          </div>
        </div>
        <div className="topbar-actions">
          {desktop && (
            <button type="button" className="ghost icon-only" onClick={() => startTour('help_button')} aria-label={t('tour.replay')} title={t('tour.replay')}>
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
              const nextTheme = theme === 'dark' ? 'light' : 'dark';
              toggleTheme();
              track('theme_changed', { theme: nextTheme });
            }}
            aria-pressed={theme === 'dark'}
            aria-label={theme === 'dark' ? t('topbar.switchToLight') : t('topbar.switchToDark')}
            title={theme === 'dark' ? t('topbar.lightMode') : t('topbar.darkMode')}
          >
            {theme === 'dark' ? (
              <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r="3" />
                <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.06 1.06M11.54 11.54l1.06 1.06M12.6 3.4l-1.06 1.06M4.46 11.54L3.4 12.6" />
              </svg>
            ) : (
              <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M13.5 9.8A5.5 5.5 0 0 1 6.2 2.5a5.5 5.5 0 1 0 7.3 7.3Z" />
              </svg>
            )}
          </button>
          <a
            className="ghost icon-only"
            href="https://github.com/mpascu/3d-printing-tag-designer"
            target="_blank"
            rel="noreferrer noopener"
            aria-label={t('topbar.github')}
            title={t('topbar.github')}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
            </svg>
          </a>
          {/* Sign in, or the account menu, sits at the far right. */}
          {CloudControls && (
            <Suspense fallback={null}>
              <CloudControls />
            </Suspense>
          )}
        </div>
      </header>

      {notice && (
        <div className="notice" role="alert">
          <p>{'key' in notice ? t(notice.key) : notice.text}</p>
          <button type="button" className="ghost" onClick={() => setNotice(null)}>
            {t('notices.dismiss')}
          </button>
        </div>
      )}

      <main className="workspace">
        <aside className="sidebar" aria-label={t('layout.settings')}>
          <ShapePanel />
          <TextPanel preview={preview} />
          <BackPanel preview={preview} />
          <ExtrasPanel />
          <footer className="sidebar-foot">
            <a href={pathForLanguage(currentLanguage(), import.meta.env.BASE_URL, 'privacy')}>{t('privacy.link')}</a>
          </footer>
        </aside>
        <section className="stage" aria-label={t('layout.stage')}>
          <div className="viewer" data-tour="viewer">
            <Viewer
              model={preview.model}
              theme={theme}
              plateColour={partColour(theme, 'plate', colours.plate, shapeId)}
              textColour={partColour(theme, 'text', colours.text, shapeId)}
              labels={{
                canvas: t('viewer.canvasLabel'),
                reset: t('viewer.reset'),
                showBack: t('viewer.showBack'),
                showFront: t('viewer.showFront'),
                noWebgl: t('viewer.noWebgl'),
              }}
              side={side}
              onSideChange={useView.getState().show}
              onInteract={trackPreview}
            >
              <ColourPickers showText={showTextColour} />
              <div className="viewer-stats" aria-label={t('viewer.dimensionsLabel')}>
                <span className="dimensions">
                  {t('viewer.dimensions', { x: mm(preview.model.size.x), y: mm(preview.model.size.y), z: mm(preview.model.size.z) })}
                </span>
                <span className="hint triangles">{t('viewer.triangles', { count: triangleCount(preview.model.bodies) })}</span>
              </div>
            </Viewer>
            {preview.font.loading && (
              <p className="viewer-note" role="status">
                {t('viewer.loadingFont')}
              </p>
            )}
          </div>
          <ExportBar preview={preview} />
        </section>
      </main>
      {tourOpen && (
        <Suspense fallback={null}>
          <Tour />
        </Suspense>
      )}
      {PaletteTool && (
        <Suspense fallback={null}>
          <PaletteTool />
        </Suspense>
      )}
    </div>
  );
}
