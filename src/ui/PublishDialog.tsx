import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
import { ApiError, publishDesign } from '../backend/client';
import { presetName, shapeName, styleName } from '../i18n/text';
import { toDocument } from '../model/document';
import { defaultSpec, type LabelSpec } from '../model/spec';
import { getShape } from '../shapes/registry';
import { useAccount } from '../state/account';
import { useCatalogue } from '../state/catalogue';
import { useStore } from '../state/store';
import { say } from '../state/toast';
import { useDrawingStyles } from '../state/drawings';
import { Bubbles, Switch } from './controls';
import { Dialog } from './Dialog';
import { DesignPicture } from './TagPicture';

export const MAX_STYLES = 3;

/** Sending the open design to the gallery. What everyone will see is shown before it goes. */
export default function PublishDialog() {
  const { t } = useTranslation();
  const spec = useStore((s) => s.spec);
  const colours = useStore((s) => s.colours);
  const startedFrom = useStore((s) => s.preset);
  const presets = useCatalogue((s) => s.presets);
  const styles = useCatalogue((s) => s.styles);
  const username = useAccount((s) => s.username) ?? '';
  const drawnIn = useDrawingStyles((s) => s.byShape[spec.shape.id]);
  const [name, setName] = useState(() => shapeName(t, getShape(spec.shape.id)));
  const [preset, setPreset] = useState(startedFrom ?? '');
  /** Null until the user picks: until then they are the ones the shape was drawn in, as far as those are still offered. */
  const [chosen, setChosen] = useState<string[] | null>(null);
  const picked = chosen ?? (drawnIn ?? []).filter((slug) => styles.some((s) => s.slug === slug)).slice(0, MAX_STYLES);
  const [hideText, setHideText] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => useAccount.setState({ publishing: false });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sending]);

  const backWords = spec.back.text.enabled ? spec.back.text.content.trim() : '';
  const words = [spec.text.content.trim(), backWords].filter(Boolean).join(' / ');
  const shown = useMemo<LabelSpec>(() => {
    const sample = t('home.sample');
    return {
      ...spec,
      text: { ...spec.text, content: hideText && spec.text.content.trim() ? sample : spec.text.content },
      back: {
        ...spec.back,
        text: { ...spec.back.text, content: hideText && backWords ? sample : spec.back.text.content },
        // The server does the same: what a code holds is never public.
        qr: { ...spec.back.qr, content: defaultSpec().back.qr.content },
      },
    };
  }, [spec, hideText, backWords, t]);
  const ready = name.trim() !== '' && !sending;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setSending(true);
    setError(null);
    try {
      const design = await publishDesign({ document: toDocument(shown, colours), name: name.trim(), preset: preset || null, styles: picked });
      useAccount.setState((s) => ({ publishing: false, revision: s.revision + 1 }));
      say(t('publish.sent', { name: design.name }), { label: t('publish.seeMine'), page: 'gallery', query: { show: 'mine' } });
      track('design_published', { has_preset: preset !== '', styles: picked.length, style_tags: picked, text_hidden: words !== '' && hideText, started_from: useStore.getState().startedFrom });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('errors.publish'));
      setSending(false);
      track('design_publish_failed', { reason: err instanceof ApiError ? err.code : 'network' });
    }
  };

  return (
    <Dialog labelledBy="publish-title" className="modal-wide">
      <div className="modal-header">
        <h2 id="publish-title">{t('publish.title')}</h2>
        <button type="button" className="ghost" disabled={sending} onClick={close}>
          {t('common.close')}
        </button>
      </div>
      <form className="split" onSubmit={(e) => void onSubmit(e)}>
        <div className="split-picture">
          <DesignPicture design={{ ...toDocument(shown, colours) }} label={t('publish.preview')} />
          <p>{t('publish.previewHint')}</p>
        </div>
        <div className="split-side">
          <div className="field">
            <label htmlFor="publish-name">{t('publish.name')}</label>
            <input id="publish-name" type="text" required value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <span className="field-label">{t('publish.author')}</span>
            <strong className="ph-mask">{username}</strong>
          </div>
          <div className="field">
            <label htmlFor="publish-preset">{t('presets.label')}</label>
            <select id="publish-preset" value={preset} onChange={(e) => setPreset(e.target.value)}>
              <option value="">{t('presets.none')}</option>
              {presets.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {presetName(t, p)}
                </option>
              ))}
            </select>
          </div>
          {styles.length > 0 && (
            <div className="field">
              <div className="field-head">
                <span className="field-label">{t('styles.label')}</span>
                <span className="hint">{t('styles.upTo', { count: MAX_STYLES })}</span>
              </div>
              <Bubbles label={t('styles.label')} options={styles.map((s) => ({ value: s.slug, label: styleName(t, s) }))} picked={picked} max={MAX_STYLES} onChange={setChosen} />
            </div>
          )}
          {(words || spec.back.qr.enabled) && (
            <div className="publish-private">
              {words && <Switch label={t('publish.hideText')} checked={hideText} onChange={setHideText} hint={hideText ? t('publish.hidden') : t('publish.shown', { text: words })} />}
              {spec.back.qr.enabled && <p className="hint">{t('publish.qr')}</p>}
            </div>
          )}
          <p className="hint">{t('publish.review')}</p>
          {error && (
            <p className="hint warning" role="alert">
              {error}
            </p>
          )}
          <div className="modal-footer">
            <button type="button" className="ghost" disabled={sending} onClick={close}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="primary" disabled={!ready}>
              {sending ? t('publish.sending') : t('publish.send')}
            </button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
