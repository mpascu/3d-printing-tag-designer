import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
import { listGallery, listLiked, type GalleryItem, type GallerySort } from '../backend/client';
import { presetName, styleName } from '../i18n/text';
import { useCatalogue } from '../state/catalogue';
import { useLikes } from '../state/likes';
import { goTo, onLink, useQuery } from '../state/route';
import { Bubbles, Segmented } from './controls';
import { DesignCard } from './DesignCard';
import { Icon } from './Icon';
import { MyDesigns } from './MyDesigns';
import { SiteFooter } from './SiteFooter';

/** One design up close, in 3D. Fetched when the first one is opened, and three.js with it. */
const GalleryDetail = lazy(() => import('./GalleryDetail'));

type Whose = 'all' | 'liked' | 'mine';
/** How long typing has to pause before the gallery is searched. */
const TYPING_MS = 300;

/** Published designs: everybody's, the ones the visitor likes, and their own with what they have saved. */
export default function GalleryPage() {
  const { t } = useTranslation();
  const show = useQuery('show');
  const whose: Whose = show === 'liked' || show === 'mine' ? show : 'all';
  const openId = useQuery('design');
  const presets = useCatalogue((s) => s.presets);
  const styles = useCatalogue((s) => s.styles);
  const showLikes = useCatalogue((s) => s.showLikes);
  const likedIds = useLikes((s) => s.ids);

  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [preset, setPreset] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [sort, setSort] = useState<GallerySort>('popular');
  const by: GallerySort = sort === 'likes' && !showLikes ? 'popular' : sort;
  const filtering = q !== '' || preset !== '' || picked.length > 0;

  const [designs, setDesigns] = useState<GalleryItem[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setQ(typed.trim()), TYPING_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  useEffect(() => {
    if (q) track('gallery_filtered', { by: 'search' });
  }, [q]);

  const load = useCallback(
    async (offset: number) => {
      if (whose === 'mine') return;
      const request = ++latest.current;
      setError(null);
      try {
        const page = await (whose === 'liked' ? listLiked : listGallery)({ q, preset, styles: picked, sort: by, offset });
        // An answer that comes after a later question is about something else.
        if (request !== latest.current) return;
        setDesigns((prev) => (offset > 0 && prev ? [...prev, ...page.designs.filter((d) => !prev.some((p) => p.id === d.id))] : page.designs));
        setMore(page.more);
      } catch (err) {
        if (request === latest.current) setError(err instanceof Error && err.message ? err.message : t('gallery.loadFailed'));
      }
    },
    [whose, q, preset, picked, by, t],
  );
  useEffect(() => {
    setDesigns(null);
    void load(0);
  }, [load]);

  const clear = () => {
    setTyped('');
    setQ('');
    setPreset('');
    setPicked([]);
  };
  // One whose heart was just taken back leaves the list of likes.
  const shown = whose === 'liked' ? designs?.filter((d) => likedIds.has(d.id)) : designs;
  const query = whose === 'all' ? undefined : { show: whose };

  return (
    <main className="page">
      <div className="page-body">
        <header className="page-head">
          <h1>{t('gallery.title')}</h1>
          <p>{t('gallery.intro')}</p>
        </header>

        <div className="filters">
          <Segmented<Whose>
            bare
            label={t('gallery.whose')}
            value={whose}
            options={[
              { value: 'all', label: t('gallery.all') },
              { value: 'liked', label: t('gallery.liked') },
              { value: 'mine', label: t('gallery.mine') },
            ]}
            onChange={(next) => {
              goTo('gallery', next === 'all' ? {} : { query: { show: next } });
              if (next === 'mine') track('my_designs_opened');
            }}
          />
          {whose !== 'mine' && (
            <>
              <label className="search" data-replay="show">
                <span className="sr-only">{t('gallery.search')}</span>
                <Icon name="search" />
                <input type="text" value={typed} maxLength={80} placeholder={t('gallery.search')} onChange={(e) => setTyped(e.target.value)} />
              </label>
              <label className="filter">
                <span>{t('presets.label')}</span>
                <select
                  value={preset}
                  onChange={(e) => {
                    setPreset(e.target.value);
                    track('gallery_filtered', { by: 'preset', value: e.target.value || null });
                  }}
                >
                  <option value="">{t('presets.any')}</option>
                  {presets.map((p) => (
                    <option key={p.slug} value={p.slug}>
                      {presetName(t, p)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="filter">
                <span>{t('gallery.sort')}</span>
                <select
                  value={by}
                  onChange={(e) => {
                    setSort(e.target.value as GallerySort);
                    track('gallery_filtered', { by: 'sort', value: e.target.value });
                  }}
                >
                  <option value="popular">{t('gallery.sorts.popular')}</option>
                  <option value="newest">{t('gallery.sorts.newest')}</option>
                  {showLikes && <option value="likes">{t('gallery.sorts.likes')}</option>}
                </select>
              </label>
              {styles.length > 0 && (
                <Bubbles
                  label={t('styles.label')}
                  options={styles.map((s) => ({ value: s.slug, label: styleName(t, s) }))}
                  picked={picked}
                  onChange={(next) => {
                    setPicked(next);
                    // The one just added, if one was: taking one away says little.
                    const added = next.find((slug) => !picked.includes(slug));
                    if (added) track('gallery_filtered', { by: 'style', value: added });
                  }}
                />
              )}
            </>
          )}
        </div>

        {whose === 'mine' ? (
          <MyDesigns />
        ) : error ? (
          <div className="empty" role="alert">
            <p>{error}</p>
            <button type="button" className="ghost" onClick={() => void load(0)}>
              {t('designs.retry')}
            </button>
          </div>
        ) : !shown ? (
          <p className="hint" role="status">
            {t('common.loading')}
          </p>
        ) : shown.length > 0 ? (
          <>
            <ul className="cards">
              {shown.map((design) => (
                <DesignCard key={design.id} design={design} query={query} />
              ))}
            </ul>
            {more && (
              <button type="button" className="ghost load-more" onClick={() => void load(designs?.length ?? 0)}>
                {t('gallery.loadMore')}
              </button>
            )}
          </>
        ) : (
          <div className="empty">
            <h2>{t(filtering ? 'gallery.noMatch.title' : whose === 'liked' ? 'gallery.noLikes.title' : 'gallery.nothing.title')}</h2>
            <p>{t(filtering ? 'gallery.noMatch.body' : whose === 'liked' ? 'gallery.noLikes.body' : 'gallery.nothing.body')}</p>
            {filtering ? (
              <button type="button" className="ghost" onClick={clear}>
                {t('gallery.noMatch.clear')}
              </button>
            ) : (
              <a className="ghost" {...onLink(whose === 'liked' ? 'gallery' : 'workshop')}>
                {t(whose === 'liked' ? 'gallery.noLikes.action' : 'gallery.toWorkshop')}
              </a>
            )}
          </div>
        )}
      </div>
      <SiteFooter className="page-foot" />
      {openId && (
        <Suspense fallback={null}>
          <GalleryDetail key={openId} id={openId} onClose={() => goTo('gallery', { query })} />
        </Suspense>
      )}
    </main>
  );
}
