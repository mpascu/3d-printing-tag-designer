import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
import type { GalleryItem } from '../backend/client';
import { toggleLike, useLikes } from '../state/likes';
import { onLink } from '../state/route';
import { useStore } from '../state/store';
import { Icon } from './Icon';
import { TagPicture } from './TagPicture';

export function LikeButton({ design }: { design: Pick<GalleryItem, 'id' | 'name' | 'likes'> }) {
  const { t } = useTranslation();
  const liked = useLikes((s) => s.ids.has(design.id));
  const onClick = () => {
    toggleLike(design.id).then(
      (now) => track('gallery_design_liked', { design_id: design.id, liked: now }),
      (err: unknown) => useStore.getState().setNotice(err instanceof Error && err.message ? err.message : t('errors.like')),
    );
  };
  return (
    <button type="button" className={liked ? 'like on' : 'like'} aria-pressed={liked} aria-label={t('gallery.like', { name: design.name })} title={liked ? t('gallery.likeRemove') : t('gallery.likeAdd')} onClick={onClick}>
      <Icon name="heart" solid={liked} />
      {design.likes !== undefined && <span>{design.likes}</span>}
    </button>
  );
}

/** One design in a grid: its picture, its name and a line under it. */
export function Card({ picture, name, under, badge, aside, ...open }: { picture: ReactNode; name: string; under: string; badge?: { text: string; tone: string }; aside?: ReactNode } & ({ href: string; onClick: ReturnType<typeof onLink>['onClick'] } | { onOpen(): void })) {
  const inside = (
    <>
      <span className="card-picture">
        {picture}
        {badge && <span className={`card-badge ${badge.tone}`}>{badge.text}</span>}
      </span>
      <span className="card-name">{name}</span>
    </>
  );
  return (
    <li className="card">
      {'href' in open ? (
        <a className="card-open" href={open.href} onClick={open.onClick}>
          {inside}
        </a>
      ) : (
        <button type="button" className="card-open" onClick={open.onOpen}>
          {inside}
        </button>
      )}
      <span className="card-under">{under}</span>
      {aside && <span className="card-aside">{aside}</span>}
    </li>
  );
}

export function DesignCard({ design, query }: { design: GalleryItem; query?: Record<string, string> }) {
  const { t } = useTranslation();
  return (
    <Card
      {...onLink('gallery', { ...query, design: design.id })}
      picture={design.preview && <TagPicture flat={design.preview} colours={design.colours} shapeId={design.shapeId} />}
      name={design.name}
      under={t('gallery.by', { name: design.author })}
      aside={<LikeButton design={design} />}
    />
  );
}
