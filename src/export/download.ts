import { loadTypeface } from '../fonts/loader';
import type { Typeface } from '../fonts/typeface';
import { buildLabel, type LabelModel } from '../model/build';
import type { DesignDocument } from '../model/document';
import type { LabelSpec } from '../model/spec';
import { slugify, uniqueFilenames } from '../model/text';
import { modelToStl, triangleCount } from './stl';
import { toThreeMf } from './threemf';

/** 3MF keeps the plate and text as separate coloured parts; STL is one colourless mesh. */
export type ExportFormat = '3mf' | 'stl';

export interface ExportOptions {
  format: ExportFormat;
  /** Product name, recorded inside the file. */
  application: string;
  /** Colours for the two parts. Only 3MF stores them. */
  colours: { plate: string; text: string };
}

const MIME: Record<ExportFormat, string> = { '3mf': 'model/3mf', stl: 'model/stl' };

function save(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before releasing the data.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export interface ExportResult {
  filename: string;
  files: number;
  triangles: number;
  bytes: number;
}

/** The bytes of one tag in the chosen format. `name` is the tag's own text. */
async function encode(model: LabelModel, name: string, options: ExportOptions): Promise<Uint8Array<ArrayBuffer> | string> {
  if (options.format === 'stl') return modelToStl(model, options.application).data;
  return toThreeMf(model, { title: name.trim() || 'Tag', application: options.application, colours: options.colours });
}

export async function downloadModel(model: LabelModel, text: string, options: ExportOptions): Promise<ExportResult> {
  const data = await encode(model, text, options);
  const blob = new Blob([data], { type: MIME[options.format] });
  const filename = `${slugify(text)}.${options.format}`;
  save(filename, blob);
  return { filename, files: 1, triangles: triangleCount(model.bodies), bytes: blob.size };
}

/** Saves a design document as a .json file named after the tag's text. */
export function downloadDesign(design: DesignDocument): ExportResult {
  const blob = new Blob([JSON.stringify(design, null, 2)], { type: 'application/json' });
  const filename = `${slugify(design.name ?? design.spec.text.content)}.json`;
  save(filename, blob);
  return { filename, files: 1, triangles: 0, bytes: blob.size };
}

/**
 * Builds one file per entry at a shared text scale and saves them as a ZIP.
 * Yields to the browser between entries so the progress display can update.
 */
export async function downloadBatch(
  spec: LabelSpec,
  font: Typeface,
  entries: string[],
  scale: number,
  options: ExportOptions,
  archiveName: string,
  onProgress: (done: number, total: number) => void,
): Promise<ExportResult> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const backFont = spec.backWatermark ? (spec.text.font === 'poppins' ? font : await loadTypeface('poppins')) : null;
  const names = uniqueFilenames(entries, options.format);
  let triangles = 0;
  for (let i = 0; i < entries.length; i++) {
    onProgress(i, entries.length);
    await new Promise((resolve) => setTimeout(resolve));
    const model = buildLabel(spec, font, { text: entries[i], maxTextScale: scale, backFont });
    zip.file(names[i], await encode(model, entries[i], options));
    triangles += triangleCount(model.bodies);
  }
  onProgress(entries.length, entries.length);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const filename = `${archiveName}.zip`;
  save(filename, blob);
  return { filename, files: entries.length, triangles, bytes: blob.size };
}
