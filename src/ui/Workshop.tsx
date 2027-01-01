import { lazy, Suspense, useEffect } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { track, trackPreview } from '../analytics';
import { triangleCount } from '../export/stl';
import { formatNumber } from '../i18n/format';
import { usePreview } from '../state/hooks';
import { usePalette } from '../state/palette';
import { useStore } from '../state/store';
import { shouldOfferTour, useTour } from '../state/tour';
import { useView } from '../state/view';
import { partColour } from '../viewer/palette';
import { Viewer } from '../viewer/Viewer';
import { ColourPickers } from './ColourPickers';
import { ExportBar } from './ExportBar';
import { BackPanel, ExtrasPanel, ShapePanel, TextPanel } from './panels';
import { SiteFooter } from './SiteFooter';

/** The tour of the Workshop. Fetched when it opens, which for most visits is never. */
const Tour = lazy(() => import('./Tour'));
/** How long a first-time visitor looks at the page as it is before the tour offers itself. */
const TOUR_DELAY_MS = 700;

/** The page where a tag is made: its settings on one side, the tag itself on the other. */
export default function Workshop() {
  const { t } = useTranslation();
  const mm = (v: number) => formatNumber(v, { maximumFractionDigits: 1 });
  const theme = useStore((s) => s.theme);
  // Redrawn when the palette tool changes a colour, in development.
  usePalette((s) => s.palette);
  const colours = useStore((s) => s.colours);
  const shapeId = useStore((s) => s.spec.shape.id);
  const origin = useStore((s) => s.origin);
  const preview = usePreview();
  // Engraved tags are a single part, so there is no text colour to pick. While a font is on its
  // way the model has no text yet: the swatch keeps its place instead of dropping out and coming back.
  const engraved = useStore((s) => s.spec.text.mode === 'engraved');
  const showTextColour = preview.model.bodies.some((body) => body.name === 'text') || (preview.font.loading && !engraved);
  const side = useView((s) => s.side);
  const tourOpen = useTour((s) => s.open);

  // A first visit on a desktop opens with the tour, once the page itself has been seen.
  useEffect(() => {
    if (!shouldOfferTour()) return;
    const timer = setTimeout(() => {
      // A dialog that opened on arrival, such as one to set a new password, has the visitor's attention first.
      if (!shouldOfferTour() || document.querySelector('.modal-backdrop')) return;
      useTour.getState().start('first_visit');
      track('tour_started', { trigger: 'first_visit' });
    }, TOUR_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <main className="workspace">
      <aside className="sidebar" data-replay="show" aria-label={t('layout.settings')}>
        <h1 className="sr-only">{t('nav.workshop')}</h1>
        {origin && (
          <p className="origin">
            <Trans i18nKey="gallery.basedOn" values={{ name: origin.name, author: origin.author }} components={{ strong: <strong /> }} />
          </p>
        )}
        <ShapePanel />
        <TextPanel preview={preview} />
        <BackPanel preview={preview} />
        <ExtrasPanel />
        <SiteFooter className="sidebar-foot" />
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
      {tourOpen && (
        <Suspense fallback={null}>
          <Tour />
        </Suspense>
      )}
    </main>
  );
}
