import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
import { presetHint, presetName } from '../i18n/text';
import { BUILT_IN_PRESETS, specFromPreset, type PresetDefaults } from '../model/presets';
import { defaultParams } from '../shapes/registry';
import { useCatalogue } from '../state/catalogue';
import { answerOpening, openInWorkshop, useOpening } from '../state/opening';
import { partColour } from '../viewer/palette';
import { Dialog } from './Dialog';
import { outlinesOf, TagPicture } from './TagPicture';

/** The questions asked on the way into the Workshop: what a new tag is for, and what to do with the one that is open. */
export function OpeningDialogs() {
  const { t } = useTranslation();
  const pending = useOpening((s) => s.pending);
  const choosing = useOpening((s) => s.choosing);
  const close = () => useOpening.setState({ choosing: false });

  useEffect(() => {
    if (!pending && !choosing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pending) answerOpening('cancel');
      else close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pending, choosing]);

  if (pending) {
    const shape = pending.kind === 'shape';
    return (
      <Dialog labelledBy="opening-title" className="modal-compact" onDismiss={() => answerOpening('cancel')}>
        <div className="modal-header">
          <h2 id="opening-title">{t(shape ? 'start.shapeTitle' : 'start.replaceTitle')}</h2>
        </div>
        <div className="modal-body">
          <p>{t(shape ? 'start.shapeBody' : 'start.replaceBody')}</p>
          <div className="modal-footer">
            <button type="button" className="ghost" onClick={() => answerOpening('cancel')}>
              {t('common.cancel')}
            </button>
            {shape && (
              <button type="button" className="ghost" onClick={() => answerOpening('replace')}>
                {t('start.onNew')}
              </button>
            )}
            <button type="button" className="primary" onClick={() => answerOpening(shape ? 'on-current' : 'replace')}>
              {t(shape ? 'start.onCurrent' : 'start.replace')}
            </button>
          </div>
        </div>
      </Dialog>
    );
  }
  return choosing ? <NewTag onClose={close} /> : null;
}

function PresetPicture({ defaults }: { defaults: PresetDefaults }) {
  const start = specFromPreset(defaults);
  // With no base there is only what is printed on it, and there is nothing on it yet: a heart stands in.
  const spec = start.base ? start : { ...start, shape: { id: 'heart', params: defaultParams('heart') } };
  const flat = outlinesOf({ spec }, null);
  return flat && <TagPicture flat={flat} colours={{ plate: null, text: partColour('light', 'plate', null) }} shapeId={spec.shape.id} />;
}

/** A new tag from scratch: blank, or with the sizes of one of the presets. */
function NewTag({ onClose }: { onClose(): void }) {
  const { t } = useTranslation();
  const presets = useCatalogue((s) => s.presets);
  const start = (preset: string | null) => {
    track('new_tag_started', { preset: BUILT_IN_PRESETS.some((p) => p.slug === preset) ? preset : preset && 'other' });
    openInWorkshop({ kind: 'new', preset });
  };
  return (
    <Dialog labelledBy="new-tag-title" onDismiss={onClose}>
      <div className="modal-header">
        <h2 id="new-tag-title">{t('start.title')}</h2>
        <button type="button" className="ghost" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
      <div className="modal-body">
        <p>{t('start.intro')}</p>
        <ul className="preset-list">
          {presets.map((preset) => (
            <li key={preset.slug}>
              <button type="button" onClick={() => start(preset.slug)}>
                <PresetPicture defaults={preset.defaults} />
                <strong>{presetName(t, preset)}</strong>
                {presetHint(t, preset) && <span className="hint">{presetHint(t, preset)}</span>}
              </button>
            </li>
          ))}
          <li>
            <button type="button" onClick={() => start(null)}>
              <PresetPicture defaults={{}} />
              <strong>{t('start.blank')}</strong>
              <span className="hint">{t('start.blankHint')}</span>
            </button>
          </li>
        </ul>
      </div>
    </Dialog>
  );
}
