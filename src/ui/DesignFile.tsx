import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
import { downloadDesign } from '../export/download';
import { documentProblemText } from '../i18n/text';
import { MAX_DOCUMENT_BYTES, toDocument } from '../model/document';
import { useStore } from '../state/store';

/**
 * Saving the design to a file and opening one again. Both happen in the
 * browser, so they work without a backend.
 */
export function DesignFile() {
  const { t } = useTranslation();
  const picker = useRef<HTMLInputElement>(null);
  const { loadDocument, setNotice } = useStore.getState();

  const onSave = () => {
    const { spec, colours } = useStore.getState();
    const design = toDocument(spec, colours);
    downloadDesign(design);
    track('design_file_exported', { shape_id: spec.shape.id, has_artwork: design.artwork !== undefined });
  };

  const onOpen = async (file: File) => {
    if (file.size > MAX_DOCUMENT_BYTES) {
      setNotice(t('file.tooLarge'));
      track('design_file_import_failed', { reason: 'too-large' });
      return;
    }
    let contents: unknown;
    try {
      contents = JSON.parse(await file.text());
    } catch {
      setNotice(t('document.not-a-design'));
      track('design_file_import_failed', { reason: 'not-a-design' });
      return;
    }
    const opened = loadDocument(contents);
    if (!opened.ok) {
      setNotice(documentProblemText(t, opened));
      track('design_file_import_failed', { reason: opened.reason });
      return;
    }
    track('design_file_imported', { shape_id: opened.document.spec.shape.id, has_artwork: opened.document.artwork !== undefined });
  };

  return (
    <>
      <button type="button" className="ghost" onClick={() => picker.current?.click()} aria-label={t('file.importLabel')} title={t('file.importLabel')}>
        <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M1.5 12.5v-9h4l1.5 2h6.5v7ZM1.5 12.5l2-5h11l-1.5 5" />
        </svg>
        <span className="ghost-label">{t('file.import')}</span>
      </button>
      <button type="button" className="ghost" onClick={onSave} aria-label={t('file.exportLabel')} title={t('file.exportLabel')}>
        <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M2.5 2.5h8.5l2.5 2.5v8.5h-11ZM5 2.5v3.5h5v-3.5M5 13.5v-4h6v4" />
        </svg>
        <span className="ghost-label">{t('file.export')}</span>
      </button>
      <input
        ref={picker}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Cleared so that choosing the same file again is still a change.
          e.target.value = '';
          if (file) void onOpen(file);
        }}
      />
    </>
  );
}
