import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
import { countUse, getGalleryDesign, reportDesign, unpublishDesign, type GalleryItem, type GalleryStatus } from '../backend/client';
import { formatNumber } from '../i18n/format';
import { presetName, styleName } from '../i18n/text';
import { buildLabel } from '../model/build';
import { parseDocument, type DesignDocument } from '../model/document';
import { FONT_IDS } from '../fonts/catalog';
import { customShapeId, registerArtwork } from '../shapes/registry';
import { artworkId } from '../shapes/artwork';
import { useAccount } from '../state/account';
import { useCatalogue } from '../state/catalogue';
import { useTypeface } from '../state/hooks';
import { openInWorkshop } from '../state/opening';
import { hrefOf } from '../state/route';
import { useStore } from '../state/store';
import { say } from '../state/toast';
import { partColour } from '../viewer/palette';
import { Viewer } from '../viewer/Viewer';
import { LikeButton } from './DesignCard';
import { Dialog } from './Dialog';

/** The design ready to be built: its artwork, if it has any, is filed under a name of its own and not listed among the visitor's shapes. */
function readable(document: DesignDocument): DesignDocument | null {
  const parsed = parseDocument(document, FONT_IDS);
  if (!parsed.ok) return null;
  const { artwork, spec } = parsed.document;
  if (!artwork || spec.shape.id !== customShapeId(artwork.id)) return parsed.document;
  const id = registerArtwork({ ...artwork, id: `seen-${artworkId(artwork.svg)}` }, { listed: false });
  return { ...parsed.document, spec: { ...spec, shape: { ...spec.shape, id } } };
}

function Preview3D({ document }: { document: DesignDocument }) {
  const { t } = useTranslation();
  const theme = useStore((s) => s.theme);
  const { spec, colours } = document;
  const font = useTypeface(spec.text.font).font;
  const backFont = useTypeface(spec.back.text.enabled ? spec.back.text.font : null).font;
  const model = useMemo(() => buildLabel(spec, font, { backFont }), [spec, font, backFont]);
  const [side, setSide] = useState<'front' | 'back'>('front');
  const hasBack = spec.base && (spec.back.text.enabled || spec.back.qr.enabled);
  const mm = (v: number) => formatNumber(v, { maximumFractionDigits: 1 });
  return (
    <div className="viewer">
      <Viewer
        model={model}
        theme={theme}
        plateColour={partColour(theme, 'plate', colours.plate, spec.shape.id)}
        textColour={partColour(theme, 'text', colours.text, spec.shape.id)}
        labels={{ canvas: t('viewer.canvasLabel'), reset: t('viewer.reset'), showBack: t('viewer.showBack'), showFront: t('viewer.showFront'), noWebgl: t('viewer.noWebgl') }}
        side={side}
        onSideChange={hasBack ? setSide : undefined}
      >
        <div className="viewer-stats" aria-label={t('viewer.dimensionsLabel')}>
          <span className="dimensions">{t('viewer.dimensions', { x: mm(model.size.x), y: mm(model.size.y), z: mm(model.size.z) })}</span>
        </div>
      </Viewer>
    </div>
  );
}

/** A gallery design up close: in 3D, with what it is for and the way into the Workshop. */
export default function GalleryDetail({ id, onClose }: { id: string; onClose(): void }) {
  const { t } = useTranslation();
  const presets = useCatalogue((s) => s.presets);
  const styles = useCatalogue((s) => s.styles);
  const [found, setFound] = useState<{ design: GalleryItem & { status?: GalleryStatus }; document: DesignDocument } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    getGalleryDesign(id).then(
      (result) => {
        if (!live) return;
        setFound(result);
        track('gallery_design_viewed', { design_id: id, mine: 'status' in result.design });
      },
      (err: unknown) => live && setError(err instanceof Error && err.message ? err.message : t('errors.openDesign')),
    );
    return () => {
      live = false;
    };
  }, [id, t]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const shown = useMemo(() => found && readable(found.document), [found]);
  const design = found?.design;
  const mine = design?.status !== undefined;
  const isPublic = !mine || design.status === 'public';

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('errors.server'));
    } finally {
      setBusy(false);
    }
  };

  const onCustomise = () => {
    if (!found) return;
    const { design: d, document } = found;
    onClose();
    openInWorkshop({
      kind: 'design',
      document,
      from: mine ? 'saved' : 'gallery',
      origin: mine ? undefined : { id: d.id, name: d.name, author: d.author },
      onAnswer: (result) => {
        if (result !== 'opened') return;
        track('gallery_design_opened', { design_id: d.id });
        if (!mine) countUse(d.id, 'open');
      },
    });
  };
  const onCopy = () =>
    act(async () => {
      try {
        await navigator.clipboard.writeText(new URL(hrefOf('gallery', { design: id }), window.location.origin).toString());
        say(t('share.copied'));
        track('gallery_link_copied', { design_id: id });
      } catch {
        // The address bar holds the same link.
        setError(t('share.copyManually'));
      }
    });
  const onReport = () =>
    act(async () => {
      await reportDesign(id);
      say(t('gallery.reported'));
      track('gallery_design_reported', { design_id: id });
    });
  const onRemove = () => {
    if (!confirming) return setConfirming(true);
    void act(async () => {
      await unpublishDesign(id);
      useAccount.setState((s) => ({ revision: s.revision + 1 }));
      say(t('gallery.removed', { name: design?.name ?? '' }));
      track('design_unpublished');
      onClose();
    });
  };

  const preset = design?.preset ? presets.find((p) => p.slug === design.preset) : undefined;
  const styleNames = design?.styles.flatMap((slug) => styles.find((s) => s.slug === slug) ?? []).map((s) => styleName(t, s)) ?? [];

  return (
    <Dialog labelledBy="gallery-detail-title" className="modal-wide" onDismiss={onClose}>
      <div className="modal-header">
        <h2 id="gallery-detail-title">{design?.name ?? t('common.loading')}</h2>
        <button type="button" className="ghost" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
      <div className="split">
        {shown ? <Preview3D document={shown} /> : <div className="viewer" />}
        <div className="split-side">
          {design && (
            <>
              <p>
                {t('gallery.by', { name: design.author })}
                {design.status && <span className={`card-badge inline ${design.status}`}>{t(`gallery.status.${design.status}`)}</span>}
              </p>
              {(preset || styleNames.length > 0) && (
                <dl className="facts">
                  {preset && (
                    <div>
                      <dt>{t('presets.label')}</dt>
                      <dd>{presetName(t, preset)}</dd>
                    </div>
                  )}
                  {styleNames.length > 0 && (
                    <div>
                      <dt>{t('styles.label')}</dt>
                      <dd>{styleNames.join(', ')}</dd>
                    </div>
                  )}
                </dl>
              )}
              <button type="button" className="primary" disabled={!shown} onClick={onCustomise}>
                {t('gallery.customise')}
              </button>
              <p className="hint">{t('gallery.customiseHint')}</p>
            </>
          )}
          {error && (
            <p className="hint warning" role="alert">
              {error}
            </p>
          )}
          {design && (
            <div className="split-actions">
              {isPublic && <LikeButton design={design} />}
              {isPublic && (
                <button type="button" className="ghost" disabled={busy} onClick={() => void onCopy()}>
                  {t('gallery.copyLink')}
                </button>
              )}
              {mine ? (
                <button type="button" className="ghost danger" disabled={busy} onClick={onRemove}>
                  {confirming ? t('gallery.confirmRemove') : t('gallery.remove')}
                </button>
              ) : (
                <button type="button" className="ghost" disabled={busy} onClick={() => void onReport()}>
                  {t('gallery.report')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
