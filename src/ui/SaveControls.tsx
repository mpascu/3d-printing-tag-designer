import { lazy, Suspense, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { designProperties, track } from '../analytics';
import { ApiError, saveDesign } from '../backend/client';
import { toDocument } from '../model/document';
import { startPublishing, useAccount } from '../state/account';
import { useStore } from '../state/store';
import { say } from '../state/toast';
import { loadUsername } from '../state/username';
import { Dialog } from './Dialog';
import { Icon } from './Icon';

const PublishDialog = lazy(() => import('./PublishDialog'));
const UsernameDialog = lazy(() => import('./UsernameDialog'));

/** The shape the design had when it was opened or last saved. */
function savedShape(): string | null {
  try {
    const [spec] = JSON.parse(useStore.getState().baseline) as [{ shape?: { id?: string } }];
    return spec.shape?.id ?? null;
  } catch {
    return null;
  }
}

/** Keeping a design and showing it to others: Save and Publish in the Workshop's footer. Connected builds only. */
export default function SaveControls() {
  const { t } = useTranslation();
  const { setDesignId, markSaved, setNotice } = useStore.getState();
  const publishing = useAccount((s) => s.publishing);
  const username = useAccount((s) => s.username);
  const [saving, setSaving] = useState(false);
  /** Set while asking whether to replace the saved copy; says if the shape differs from it. */
  const [asking, setAsking] = useState<{ shapeChanged: boolean } | null>(null);

  useEffect(() => {
    if (!asking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAsking(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [asking]);

  // Publishing needs to know who it is by. It usually does already; this is for when that could not be loaded.
  useEffect(() => {
    if (!publishing || username !== undefined) return;
    loadUsername().catch((err: unknown) => {
      useAccount.setState({ publishing: false });
      setNotice(err instanceof Error && err.message ? err.message : t('errors.username'));
    });
  }, [publishing, username, setNotice, t]);

  const save = async (asNew: boolean) => {
    if (saving) return;
    setAsking(null);
    const { spec, colours, designId: currentId } = useStore.getState();
    const designId = asNew ? null : currentId;
    const design = designProperties(spec, colours);
    setSaving(true);
    setNotice(null);
    try {
      const saved = await saveDesign(toDocument(spec, colours), designId);
      const now = useStore.getState();
      // The user may have gone on, or opened something else, while it was being saved.
      if (now.designId === currentId && now.spec.shape.id === spec.shape.id) {
        setDesignId(saved.id);
        if (now.spec === spec && now.colours === colours) markSaved();
      }
      useAccount.setState((s) => ({ revision: s.revision + 1 }));
      say(t('designs.savedPrivately', { name: saved.name }), { label: t('publish.seeMine'), page: 'gallery', query: { show: 'mine' } });
      track('design_saved', { ...design, is_new: designId === null, started_from: useStore.getState().startedFrom });
    } catch (err) {
      setNotice(err instanceof Error && err.message ? err.message : t('errors.save'));
      track('design_save_failed', { reason: err instanceof ApiError ? err.code : 'network' });
    } finally {
      setSaving(false);
    }
  };

  /** A design that already has a saved copy asks first: saving would replace that copy. */
  const onSave = () => {
    const { spec, designId } = useStore.getState();
    if (designId === null) void save(false);
    else setAsking({ shapeChanged: savedShape() !== spec.shape.id });
  };

  return (
    <>
      <button type="button" className="ghost worded" data-tour="library" disabled={saving} onClick={onSave} aria-label={t('designs.save')} title={t('designs.save')}>
        <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4.5 12.5h7.2a2.8 2.8 0 0 0 .4-5.57A4 4 0 0 0 4.3 5.6 2.7 2.7 0 0 0 4.5 12.5Z" />
        </svg>
        <span className="ghost-label">{saving ? t('designs.saving') : t('designs.save')}</span>
      </button>
      <button type="button" className="ghost worded" data-tour="library" onClick={startPublishing} aria-label={t('publish.action')} title={t('publish.action')}>
        <Icon name="globe" />
        <span className="ghost-label">{t('publish.action')}</span>
      </button>

      {asking && (
        <Dialog labelledBy="save-confirm-title" className="modal-compact" onDismiss={() => setAsking(null)}>
          <div className="modal-header">
            <h2 id="save-confirm-title">{t('designs.replaceTitle')}</h2>
          </div>
          <div className="modal-body">
            <p>{asking.shapeChanged ? t('designs.replaceShapeChanged') : t('designs.replaceSame')}</p>
            <div className="modal-footer">
              <button type="button" className="ghost" onClick={() => setAsking(null)}>
                {t('common.cancel')}
              </button>
              <button type="button" className="ghost" onClick={() => void save(true)}>
                {t('designs.saveAsNew')}
              </button>
              <button type="button" className="primary" onClick={() => void save(false)}>
                {t('designs.replace')}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {publishing && username !== undefined && (
        <Suspense fallback={null}>{username === null ? <UsernameDialog /> : <PublishDialog />}</Suspense>
      )}
    </>
  );
}
