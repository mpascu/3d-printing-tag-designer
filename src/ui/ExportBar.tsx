import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import posthog from 'posthog-js';
import { brand } from '../brand';
import { downloadBatch, downloadModel, type ExportFormat, type ExportOptions, type ExportResult } from '../export/download';
import { formatNumber } from '../i18n/format';
import { issueText } from '../i18n/text';
import { slugify } from '../model/text';
import type { Preview } from '../state/hooks';
import { useStore } from '../state/store';
import { partColour } from '../viewer/palette';
import { DesignFile } from './DesignFile';

/** The formats are named by their file extension in every language. */
const FORMATS: { value: ExportFormat; label: string }[] = [
  { value: '3mf', label: '3MF' },
  { value: 'stl', label: 'STL' },
];

export function ExportBar({ preview }: { preview: Preview }) {
  const { t } = useTranslation();
  const fileSize = (bytes: number) =>
    bytes < 1024 * 1024
      ? t('export.sizeKb', { value: formatNumber(Math.max(1, Math.round(bytes / 1024))) })
      : t('export.sizeMb', { value: formatNumber(bytes / 1024 / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
  const posthogEnabled = Boolean(import.meta.env.VITE_POSTHOG_KEY && import.meta.env.VITE_POSTHOG_HOST);
  const { model, font, batch } = preview;
  const format = useStore((s) => s.exportFormat);
  const { setExportFormat, reset } = useStore.getState();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const many = batch !== null && batch.entries.length > 1;
  const nothingToExport = batch !== null && batch.entries.length === 0;
  const busy = progress !== null;
  const disabled = busy || nothingToExport || font.loading;

  const onDownload = async () => {
    // Read the latest design and colours at click time rather than the deferred preview copy.
    const { spec, theme, colours } = useStore.getState();
    const options: ExportOptions = {
      format,
      application: brand.name,
      colours: {
        plate: partColour(theme, 'plate', colours.plate, spec.shape.id),
        text: partColour(theme, 'text', colours.text, spec.shape.id),
      },
    };
    setError(null);
    setResult(null);
    try {
      let exported: ExportResult;
      if (many && font.font) {
        setProgress({ done: 0, total: batch.entries.length });
        const archive = `${slugify(brand.shortName)}-${batch.entries.length}`;
        exported = await downloadBatch(spec, font.font, batch.entries, batch.scale, options, archive, (done, total) => setProgress({ done, total }));
      } else {
        exported = await downloadModel(model, batch ? batch.entries[0] : spec.text.content, options);
      }
      setResult(exported);
      if (posthogEnabled) {
        posthog.capture('design_downloaded', {
          format,
          is_batch: many,
          tag_count: batch?.entries.length ?? 1,
          file_count: exported.files,
          file_size_bytes: exported.bytes,
        });
        posthog.logger.info('design export completed', {
          format,
          is_batch: many,
          tag_count: batch?.entries.length ?? 1,
          file_count: exported.files,
          file_size_bytes: exported.bytes,
        });
      }
    } catch (err) {
      setError(t('export.failed'));
      if (import.meta.env.DEV) console.error(err);
      if (posthogEnabled) {
        // The visitor is shown a plain sentence; what actually went wrong is kept here.
        const reason = err instanceof Error ? err.message : String(err);
        posthog.capture('design_download_failed', { format, is_batch: many });
        posthog.logger.warn('design export failed', { format, is_batch: many, reason });
      }
    } finally {
      setProgress(null);
    }
  };

  const formatLabel = FORMATS.find((f) => f.value === format)!.label;

  return (
    <div className="export-bar">
      <div className="export-left">
        <div className="export-file-actions">
          {/* Connected builds put Save design and My designs here (see CloudControls). */}
          {import.meta.env.VITE_API_URL && <div id="cloud-actions-slot" className="export-cloud-actions" />}
          <DesignFile />
          <button
            type="button"
            className="ghost"
            onClick={() => {
              reset();
              if (posthogEnabled) posthog.capture('design_reset');
            }}
            aria-label={t('export.startOver')}
            title={t('export.startOver')}
          >
            <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2.6 8a5.4 5.4 0 1 0 1.6-3.8L2.5 5.9" />
              <path d="M2.5 2.6v3.3h3.3" />
            </svg>
            <span className="ghost-label">{t('export.startOver')}</span>
          </button>
        </div>
        {(model.warnings.length > 0 || nothingToExport || error || result) && (
          <div className="export-info">
            {model.issues.map((issue) => (
              <p key={issue.code} className="hint warning" role="status">
                {issueText(t, issue)}
              </p>
            ))}
            {nothingToExport && <p className="hint">{t('export.nothingToExport')}</p>}
            {error && (
              <p className="hint warning" role="alert">
                {error}
              </p>
            )}
            {result && !error && (
              <p className="hint" role="status">
                {result.files > 1
                  ? t('export.savedFiles', { filename: result.filename, count: result.files, size: fileSize(result.bytes) })
                  : t('export.saved', { filename: result.filename, size: fileSize(result.bytes) })}
              </p>
            )}
          </div>
        )}
      </div>
      <div className="export-actions">
        <div className="segmented format" role="radiogroup" aria-label={t('export.formatLabel')}>
          {FORMATS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="radio"
              aria-checked={f.value === format}
              title={t(`export.about.${f.value}`)}
              className={f.value === format ? 'active' : ''}
              onClick={() => {
                setExportFormat(f.value);
                if (posthogEnabled) posthog.capture('export_format_selected', { format: f.value });
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button type="button" className="primary" disabled={disabled} onClick={onDownload}>
          {busy && <span className="progress" style={{ width: `${(progress.done / progress.total) * 100}%` }} aria-hidden="true" />}
          <span className="primary-label">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3v12m0 0-5-5m5 5 5-5M4 19h16" />
            </svg>
            {busy
              ? t('export.building', { current: Math.min(progress.done + 1, progress.total), total: progress.total })
              : many
                ? t('export.downloadZip', { count: batch.entries.length })
                : t('export.download', { format: formatLabel })}
          </span>
        </button>
      </div>
    </div>
  );
}
