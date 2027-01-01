import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
import { deleteDesign, getDesign, listDesigns, listPublished, renameDesign, shareDesign, shareUrl, unshareDesign, type DesignSummary, type OwnGalleryItem } from '../backend/client';
import { downloadDesign } from '../export/download';
import { formatDate } from '../i18n/format';
import { askToSignIn, isSignedIn, useAccount } from '../state/account';
import { openInWorkshop } from '../state/opening';
import { onLink } from '../state/route';
import { useStore } from '../state/store';
import { Card } from './DesignCard';
import { Dialog } from './Dialog';
import { DesignPicture, TagPicture } from './TagPicture';

type Mine = { kind: 'saved'; at: string; design: DesignSummary } | { kind: 'published'; at: string; design: OwnGalleryItem };

const day = (iso: string) => formatDate(iso, { dateStyle: 'medium' });

function SavedPicture({ design }: { design: DesignSummary }) {
  if (!design.spec) return null;
  return <DesignPicture design={{ spec: design.spec, colours: design.colours ?? { plate: null, text: null }, artwork: design.artwork }} />;
}

/** What the user has saved and what they have published, newest first, each saying who can see it. */
export function MyDesigns() {
  const { t } = useTranslation();
  const signedIn = useAccount(isSignedIn);
  const userId = useAccount((s) => s.user?.id);
  const revision = useAccount((s) => s.revision);
  const [mine, setMine] = useState<Mine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [saved, published] = await Promise.all([listDesigns(), listPublished()]);
      const all: Mine[] = [
        ...saved.map((design): Mine => ({ kind: 'saved', at: design.updatedAt, design })),
        ...published.map((design): Mine => ({ kind: 'published', at: design.createdAt, design })),
      ];
      setMine(all.sort((a, b) => b.at.localeCompare(a.at)));
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('errors.loadDesigns'));
    }
  }, [t]);
  useEffect(() => void load(), [load, userId, revision]);

  const open = mine?.find((m) => m.kind === 'saved' && m.design.id === openId);
  const patch = (id: string, change: Partial<DesignSummary>) =>
    setMine((prev) => prev && prev.map((m) => (m.kind === 'saved' && m.design.id === id ? { ...m, design: { ...m.design, ...change } } : m)));

  if (error) {
    return (
      <div className="empty" role="alert">
        <p>{error}</p>
        <button type="button" className="ghost" onClick={() => void load()}>
          {t('designs.retry')}
        </button>
      </div>
    );
  }
  if (!mine) {
    return (
      <p className="hint" role="status">
        {t('common.loading')}
      </p>
    );
  }
  if (mine.length === 0) {
    return (
      <div className="empty">
        <h2>{t('gallery.noMine.title')}</h2>
        <p>{t('gallery.noMine.body')}</p>
        {!signedIn && <p>{t('gallery.noMine.signIn')}</p>}
        <div className="empty-actions">
          <a className="ghost" {...onLink('workshop')}>
            {t('gallery.toWorkshop')}
          </a>
          {!signedIn && (
            <button type="button" className="ghost" onClick={() => askToSignIn()}>
              {t('auth.titles.signin')}
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <>
      <ul className="cards">
        {mine.map((m) =>
          m.kind === 'saved' ? (
            <Card
              key={`saved-${m.design.id}`}
              onOpen={() => setOpenId(m.design.id)}
              picture={<SavedPicture design={m.design} />}
              name={m.design.name}
              under={day(m.at)}
              badge={m.design.shareId ? { text: t('designs.shared'), tone: 'shared' } : { text: t('gallery.status.private'), tone: 'private' }}
            />
          ) : (
            <Card
              key={`published-${m.design.id}`}
              {...onLink('gallery', { show: 'mine', design: m.design.id })}
              picture={m.design.preview && <TagPicture flat={m.design.preview} colours={m.design.colours} shapeId={m.design.shapeId} />}
              name={m.design.name}
              under={day(m.at)}
              badge={{ text: t(`gallery.status.${m.design.status}`), tone: m.design.status }}
            />
          ),
        )}
      </ul>
      {open?.kind === 'saved' && (
        <SavedDesignDialog
          design={open.design}
          onChange={(change) => patch(open.design.id, change)}
          onDeleted={() => {
            setMine((prev) => prev && prev.filter((m) => m !== open));
            setOpenId(null);
          }}
          onClose={() => setOpenId(null)}
        />
      )}
    </>
  );
}

/** One saved design: open it, rename it, share it by link, take it out as a file or delete it. */
function SavedDesignDialog({ design, onChange, onDeleted, onClose }: { design: DesignSummary; onChange(change: Partial<DesignSummary>): void; onDeleted(): void; onClose(): void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(design.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sharing, setSharing] = useState(design.shareId !== null);
  const [copied, setCopied] = useState(false);
  const { id, shareId } = design;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const act = async (work: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  };
  const usedBy = (d: Awaited<ReturnType<typeof getDesign>>) => ({ shape_id: d.document.spec.shape.id, has_artwork: d.document.artwork !== undefined });

  const onOpen = () =>
    act(async () => {
      const saved = await getDesign(id);
      onClose();
      openInWorkshop({
        kind: 'design',
        document: saved.document,
        from: 'saved',
        designId: saved.id,
        onAnswer: (result) => {
          if (result !== 'opened') return;
          if (saved.artworkRemoved) useStore.getState().setNotice(t('designs.artworkRemoved'));
          track('design_opened', usedBy(saved));
        },
      });
    }, t('errors.openDesign'));
  const onDownload = () =>
    act(async () => {
      const saved = await getDesign(id);
      downloadDesign(saved.document);
      track('saved_design_downloaded', usedBy(saved));
    }, t('errors.downloadDesign'));
  const onRename = () =>
    act(async () => {
      const saved = await renameDesign(id, name.trim());
      onChange({ name: saved.name, updatedAt: saved.updatedAt });
      track('design_renamed');
    }, t('errors.rename'));
  const onShare = () =>
    act(async () => {
      onChange({ shareId: await shareDesign(id) });
      track('share_link_created');
    }, t('errors.share'));
  const onStopSharing = () =>
    act(async () => {
      await unshareDesign(id);
      onChange({ shareId: null });
      setSharing(false);
      track('share_link_removed');
    }, t('errors.unshare'));
  const onDelete = () => {
    if (!confirming) return setConfirming(true);
    void act(async () => {
      await deleteDesign(id);
      if (useStore.getState().designId === id) useStore.getState().setDesignId(null);
      track('design_deleted');
      onDeleted();
    }, t('errors.deleteDesign'));
  };
  const onCopy = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      track('share_link_copied');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(t('share.copyManually'));
    }
  };

  return (
    <Dialog labelledBy="saved-design-title" className="modal-wide" onDismiss={onClose}>
      <div className="modal-header">
        <h2 id="saved-design-title">{design.name}</h2>
        <button type="button" className="ghost" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
      <div className="split">
        <div className="split-picture">
          <SavedPicture design={design} />
        </div>
        <div className="split-side">
          <p className="hint">{formatDate(design.updatedAt, { dateStyle: 'medium', timeStyle: 'short' })}</p>
          <button type="button" className="primary" disabled={busy} onClick={() => void onOpen()}>
            {t('home.open')}
          </button>
          <form
            className="field"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim() && name.trim() !== design.name) void onRename();
            }}
          >
            <label htmlFor="saved-name">{t('designs.nameLabel')}</label>
            <div className="inline-form">
              <input id="saved-name" type="text" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
              <button type="submit" className="ghost" disabled={busy || !name.trim() || name.trim() === design.name}>
                {t('designs.rename')}
              </button>
            </div>
          </form>
          {sharing && (
            <div className="field" role="region" aria-label={t('share.label')}>
              <p className="hint">{t('share.warning')}</p>
              {shareId ? (
                <>
                  <input type="text" readOnly value={shareUrl(shareId)} aria-label={t('share.link')} onFocus={(e) => e.currentTarget.select()} />
                  <div className="split-actions">
                    <button type="button" className="ghost" onClick={() => void onCopy(shareUrl(shareId))}>
                      {copied ? t('share.copied') : t('share.copy')}
                    </button>
                    <button type="button" className="ghost danger" disabled={busy} onClick={() => void onStopSharing()}>
                      {t('share.stop')}
                    </button>
                  </div>
                </>
              ) : (
                <div className="split-actions">
                  <button type="button" className="ghost" disabled={busy} onClick={() => void onShare()}>
                    {t('share.create')}
                  </button>
                  <button type="button" className="ghost" onClick={() => setSharing(false)}>
                    {t('common.cancel')}
                  </button>
                </div>
              )}
            </div>
          )}
          {error && (
            <p className="hint warning" role="alert">
              {error}
            </p>
          )}
          {confirming && <p className="hint warning">{t('designs.confirmDelete', { name: design.name })}</p>}
          <div className="split-actions">
            {!sharing && (
              <button type="button" className="ghost" disabled={busy} onClick={() => setSharing(true)}>
                {t('share.share')}
              </button>
            )}
            <button type="button" className="ghost" disabled={busy} onClick={() => void onDownload()}>
              {t('designs.download')}
            </button>
            <button type="button" className="ghost danger" disabled={busy} onClick={onDelete}>
              {confirming ? t('designs.confirmDeleteLabel') : t('designs.delete')}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
