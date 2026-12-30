import { lazy, Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { usePage } from './state/route';
import { loadCatalogue } from './state/catalogue';
import { useStore } from './state/store';
import { OpeningDialogs } from './ui/OpeningDialogs';
import { SiteHeader } from './ui/SiteHeader';
import { ToastLine } from './ui/ToastLine';

/** A floating window for trying palette colours out. Development only: a production build leaves it out. */
const PaletteTool = import.meta.env.DEV ? lazy(() => import('./dev/PaletteTool')) : null;
const Workshop = lazy(() => import('./ui/Workshop'));
/** The other pages need a backend. Static builds leave them out. */
const HomePage = import.meta.env.VITE_API_URL ? lazy(() => import('./ui/HomePage')) : null;
const GalleryPage = import.meta.env.VITE_API_URL ? lazy(() => import('./ui/GalleryPage')) : null;
const CreatePage = import.meta.env.VITE_API_URL ? lazy(() => import('./ui/CreatePage')) : null;

export function App() {
  const { t } = useTranslation();
  const page = usePage();
  const theme = useStore((s) => s.theme);
  const notice = useStore((s) => s.notice);
  const { setNotice } = useStore.getState();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  // Asked for again on a later page when the server could not be reached.
  useEffect(loadCatalogue, [page]);

  return (
    <div className={`app on-${page}`}>
      <SiteHeader page={page} />
      {notice && (
        <div className="notice" role="alert">
          <p>{'key' in notice ? t(notice.key) : notice.text}</p>
          <button type="button" className="ghost" onClick={() => setNotice(null)}>
            {t('notices.dismiss')}
          </button>
        </div>
      )}
      <Suspense fallback={<div className="page-wait" />}>
        {page === 'app' && HomePage && <HomePage />}
        {page === 'gallery' && GalleryPage && <GalleryPage />}
        {page === 'create' && CreatePage && <CreatePage />}
        {page === 'workshop' && <Workshop />}
      </Suspense>
      <OpeningDialogs />
      <ToastLine />
      {PaletteTool && (
        <Suspense fallback={null}>
          <PaletteTool />
        </Suspense>
      )}
    </div>
  );
}
