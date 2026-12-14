import { useState } from 'react';
import posthog from 'posthog-js';
import { brand } from '../brand';
import { downloadBatch, downloadModel, type ExportFormat, type ExportOptions, type ExportResult } from '../export/download';
import { slugify } from '../model/text';
import type { Preview } from '../state/hooks';
import { useStore } from '../state/store';
import { partColour } from '../viewer/palette';
import { DesignFile } from './DesignFile';

function fileSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const FORMATS: { value: ExportFormat; label: string; about: string }[] = [
  { value: '3mf', label: '3MF', about: 'Keeps the plate and text as separate coloured parts, for multi-colour printing.' },
  { value: 'stl', label: 'STL', about: 'A single mesh with no colour. Works with every slicer.' },
];

export function ExportBar({ preview }: { preview: Preview }) {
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
      setError(err instanceof Error ? err.message : 'The file could not be created.');
      if (posthogEnabled) {
        posthog.capture('design_download_failed', { format, is_batch: many });
        posthog.logger.warn('design export failed', { format, is_batch: many });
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
            aria-label="Start over"
            title="Start over"
          >
            <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2.6 8a5.4 5.4 0 1 0 1.6-3.8L2.5 5.9" />
              <path d="M2.5 2.6v3.3h3.3" />
            </svg>
            <span className="ghost-label">Start over</span>
          </button>
        </div>
        {(model.warnings.length > 0 || nothingToExport || error || result) && (
          <div className="export-info">
            {model.warnings.map((w) => (
              <p key={w} className="hint warning" role="status">
                {w}
              </p>
            ))}
            {nothingToExport && <p className="hint">Add at least one tag text to download a batch.</p>}
            {error && (
              <p className="hint warning" role="alert">
                {error}
              </p>
            )}
            {result && !error && (
              <p className="hint" role="status">
                Saved {result.filename}
                {result.files > 1 ? ` with ${result.files} files` : ''} ({fileSize(result.bytes)}).
              </p>
            )}
          </div>
        )}
      </div>
      <div className="export-actions">
        <div className="segmented format" role="radiogroup" aria-label="File format">
          {FORMATS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="radio"
              aria-checked={f.value === format}
              title={f.about}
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
            {busy ? (
              `Building ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`
            ) : many ? (
              `Download ZIP (${batch.entries.length} tags)`
            ) : (
              `Download ${formatLabel}`
            )}
          </span>
        </button>
      </div>
    </div>
  );
}
