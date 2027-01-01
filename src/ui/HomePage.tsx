import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
import { listGallery, type GalleryItem } from '../backend/client';
import { candidateFonts } from '../fonts/coverage';
import { loadTypeface } from '../fonts/loader';
import { missingGlyphs } from '../fonts/typeface';
import { toDocument } from '../model/document';
import { openInWorkshop, useOpening } from '../state/opening';
import { onLink } from '../state/route';
import { drawingShape, drawingSpec, FIRST_NAME, INK, showcaseTags, type ShowcaseTag } from '../state/showcase';
import { isEdited, useStore } from '../state/store';
import { DesignCard } from './DesignCard';
import { Icon } from './Icon';
import { SiteFooter } from './SiteFooter';
import { DesignPicture } from './TagPicture';

const POPULAR = 8;

/** A tag's design with other words on it, in its own font or, for letters that one does not have, in one that does. */
function useWords(tag: ShowcaseTag, text: string): ShowcaseTag {
  const [other, setOther] = useState<{ text: string; font: string } | null>(null);
  useEffect(() => {
    let live = true;
    loadTypeface(tag.spec.text.font).then(
      (face) => {
        const [font] = candidateFonts(missingGlyphs(face, text), tag.spec.text.font);
        if (live) setOther(font ? { text, font } : null);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [tag, text]);
  return useMemo(() => {
    const font = other?.text === text ? other.font : tag.spec.text.font;
    return { ...tag, spec: { ...tag.spec, text: { ...tag.spec.text, content: text, font } } };
  }, [tag, text, other]);
}

function BedTag({ tag, text, own }: { tag: ShowcaseTag; text: string; own: boolean }) {
  const { t } = useTranslation();
  const worded = useWords(tag, text);
  return (
    <li>
      <button
        type="button"
        aria-label={t('home.openNamed', { name: text })}
        onClick={() => {
          track('showcase_tag_opened', { tag: tag.id, own_text: own });
          openInWorkshop({ kind: 'design', document: toDocument(worded.spec, worded.colours), from: 'home' });
        }}
      >
        <DesignPicture design={worded} />
        <span className="bed-open">
          {t('home.open')} <Icon name="arrow" />
        </span>
      </button>
    </li>
  );
}

/** The first page: the visitor's own words on real tags, three ways to start, and what others have made. */
export default function HomePage() {
  const { t } = useTranslation();
  const [typed, setTyped] = useState(FIRST_NAME);
  const text = useDeferredValue(typed.trim() || t('home.sample'));
  const [tags] = useState(showcaseTags);
  const [cat] = useState(() => drawingSpec(drawingShape('cat')));
  const [popular, setPopular] = useState<GalleryItem[]>([]);
  const edited = useStore(isEdited);
  const spec = useStore((s) => s.spec);
  const colours = useStore((s) => s.colours);

  useEffect(() => {
    let live = true;
    listGallery().then(
      ({ designs }) => live && setPopular(designs.slice(0, POPULAR)),
      () => {
        // The rest of the page does without.
      },
    );
    return () => {
      live = false;
    };
  }, []);

  return (
    <main className="page">
      <section className="bed">
        <div className="bed-head">
          <h1>{t('home.title')}</h1>
          <label className="bed-input" data-replay="show">
            <span>{t('home.textLabel')}</span>
            <input type="text" value={typed} maxLength={24} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
          </label>
        </div>
        <ul className="bed-tags">
          {tags.map((tag) => (
            <BedTag key={tag.id} tag={tag} text={text} own={typed !== FIRST_NAME} />
          ))}
        </ul>
      </section>

      <div className="page-body">
        {edited && (
          <a className="resume" {...onLink('workshop')}>
            <span className="resume-picture">
              <DesignPicture design={toDocument(spec, colours)} />
            </span>
            <span className="resume-words">
              <strong>{t('home.resumeTitle')}</strong>
              <span className="hint">{t('home.resumeBody')}</span>
            </span>
            <span className="resume-go">
              {t('home.resume')} <Icon name="arrow" />
            </span>
          </a>
        )}

        <nav className="paths" aria-label={t('home.pathsLabel')}>
          <a className="path" {...onLink('gallery')}>
            <span className="path-picture path-gallery">
              {tags.slice(0, 3).map((tag) => (
                <DesignPicture key={tag.id} design={{ ...tag, spec: { ...tag.spec, text: { ...tag.spec.text, content: FIRST_NAME } } }} />
              ))}
            </span>
            <span className="path-words">
              <strong>{t('home.paths.gallery.title')}</strong>
              <span>{t('home.paths.gallery.body')}</span>
            </span>
          </a>
          <a className="path" {...onLink('create')}>
            <span className="path-picture path-create">
              <span className="path-quote">{t('home.quote')}</span>
              <Icon name="arrow" />
              <DesignPicture design={{ spec: cat, colours: INK }} />
            </span>
            <span className="path-words">
              <strong>{t('home.paths.create.title')}</strong>
              <span>{t('home.paths.create.body')}</span>
            </span>
          </a>
          <button type="button" className="path" onClick={() => useOpening.setState({ choosing: true })}>
            <span className="path-picture">
              <DesignPicture design={{ spec: { ...tags[4].spec, border: { ...tags[4].spec.border, enabled: false }, text: { ...tags[4].spec.text, content: '' } }, colours: { plate: null, text: null } }} />
            </span>
            <span className="path-words">
              <strong>{t('home.paths.blank.title')}</strong>
              <span>{t('home.paths.blank.body')}</span>
            </span>
          </button>
        </nav>

        {popular.length > 0 && (
          <section>
            <div className="row-head">
              <h2>{t('home.popular')}</h2>
              <a className="text-link" {...onLink('gallery')}>
                {t('home.seeAll')}
              </a>
            </div>
            <ul className="cards">
              {popular.map((design) => (
                <DesignCard key={design.id} design={design} />
              ))}
            </ul>
          </section>
        )}
      </div>
      <SiteFooter className="page-foot" />
    </main>
  );
}
