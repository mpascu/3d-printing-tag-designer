import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import posthog from 'posthog-js';
import { BUILT_IN_PRESETS } from '../model/presets';
import { analyticsEnabled, designProperties, track } from '../analytics';
import { brand } from '../brand';
import { downloadBatch, downloadModel, type ExportFormat, type ExportOptions, type ExportResult } from '../export/download';
import { formatNumber } from '../i18n/format';
import { issueText } from '../i18n/text';
import { slugify } from '../model/text';
import type { Preview } from '../state/hooks';
import { useStore } from '../state/store';
import { partColour } from '../viewer/palette';
import { useOpening } from '../state/opening';
import { DesignFile } from './DesignFile';
import { Icon } from './Icon';

/** Saving and publishing. Static builds leave them out. */
const SaveControls = import.meta.env.VITE_API_URL ? lazy(() => import('./SaveControls')) : null;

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
  const { model, font, batch } = preview;
  const format = useStore((s) => s.exportFormat);
  const { setExportFormat } = useStore.getState();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const many = batch !== null && batch.entries.length > 1;
  const nothingToExport = batch !== null && batch.entries.length === 0;
  const busy = progress !== null;
  const disabled = busy || nothingToExport || font.loading;

  const onDownload = async () => {
    // Read the latest design and colours at click time rather than the deferred preview copy.
    const { spec, theme, colours, startedFrom, preset } = useStore.getState();
    const options: ExportOptions = {
      format,
      application: brand.name,
      colours: {
        plate: partColour(theme, 'plate', colours.plate, spec.shape.id),
        text: partColour(theme, 'text', colours.text, spec.shape.id),
      },
    };
    const design = designProperties(spec, colours, batch?.entries);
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
      const { origin } = useStore.getState();
      // The gallery counts how often its designs are made.
      if (import.meta.env.VITE_API_URL && origin) void import('../backend/client').then(({ countUse }) => countUse(origin.id, 'download'));
      track('design_downloaded', {
        ...design,
        started_from: startedFrom,
        preset: BUILT_IN_PRESETS.some((p) => p.slug === preset) ? preset : preset && 'other',
        format,
        is_batch: many,
        tag_count: batch?.entries.length ?? 1,
        file_count: exported.files,
        file_size_bytes: exported.bytes,
      });
      if (analyticsEnabled) {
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
      track('design_download_failed', { ...design, format, is_batch: many });
      if (analyticsEnabled) {
        // The visitor is shown a plain sentence; what actually went wrong is kept here.
        const reason = err instanceof Error ? err.message : String(err);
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
          {SaveControls && (
            <Suspense fallback={null}>
              <SaveControls />
            </Suspense>
          )}
          <button type="button" className="ghost new-tag" onClick={() => useOpening.setState({ choosing: true })} aria-label={t('start.action')} title={t('start.action')}>
            <Icon name="plus" />
            <span className="ghost-label">{t('start.action')}</span>
          </button>
          <DesignFile />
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
                track('export_format_selected', { format: f.value });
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
