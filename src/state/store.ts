import { create } from 'zustand';
import type { Theme } from '../brand';
import { persist } from 'zustand/middleware';
import { FONT_IDS } from '../fonts/catalog';
import type { ExportFormat } from '../export/download';
import { hexColour, parseDocument, type ParsedDocument } from '../model/document';
import { defaultSpec, sanitizeSpec, type LabelSpec } from '../model/spec';
import { keepArtwork, touchArtwork } from '../shapes/custom';
import { artworkOf, customShapeId, defaultParams, getShape, isCustomShapeId, registerArtwork, unregisterArtwork } from '../shapes/registry';
import { cleanSeed, freshSeed, isFreshSpec, seededSpec, type Seed } from './fresh';

export type { Theme };

/**
 * Something to tell the visitor. The store's own notices are kept as a key
 * and worded when shown, because the store is restored before the language is
 * known; a notice from anywhere else arrives already worded.
 */
export type Notice = { text: string } | { key: 'notices.shapeMissing' };

interface AppState {
  spec: LabelSpec;
  /** Last-used dimensions per shape, so switching back restores them. */
  shapeMemory: Record<string, Record<string, number>>;
  batch: { enabled: boolean; raw: string };
  theme: Theme;
  /** Preview colours picked by the user; null means the theme's default. */
  colours: { plate: string | null; text: string | null };
  exportFormat: ExportFormat;

  /** The hole settings in use before a shape with its own hole preset replaced them. */
  holeBeforePreset: Pick<LabelSpec['hole'], 'enabled' | 'style'> | null;
  /** The backend id of the currently open saved design, or null for an unsaved draft. */
  designId: string | null;
  /** The sample text and font a fresh design was last given (see `fresh.ts`), or null if it never was. */
  seed: Seed | null;
  /** Something the user should be told, such as why a file could not be opened. Not saved. */
  notice: Notice | null;

  setShape(id: string): void;
  setShapeParam(key: string, value: number): void;
  setThickness(value: number): void;
  setText(patch: Partial<LabelSpec['text']>): void;
  setHole(patch: Partial<LabelSpec['hole']>): void;
  setBorder(patch: Partial<LabelSpec['border']>): void;
  setMirror(value: boolean): void;
  setBackWatermark(value: boolean): void;
  setBatch(patch: Partial<AppState['batch']>): void;
  /** Replaces the whole spec, e.g. from an import or a generated design. */
  loadSpec(input: unknown): void;
  /**
   * Replaces the design with a design document, such as the contents of a
   * design file. The input is untrusted. Nothing changes when it is refused.
   * Clears `designId` unless one is given (e.g. when opening a saved design).
   */
  loadDocument(input: unknown, options?: { designId?: string | null }): ParsedDocument;
  setDesignId(id: string | null): void;
  setNotice(notice: string | Notice | null): void;
  setColour(part: 'plate' | 'text', value: string): void;
  setExportFormat(format: ExportFormat): void;
  toggleTheme(): void;
  /** Starts over with a fresh design, in the language in use. */
  reset(): void;
  /**
   * Puts the sample of the language in use into a design nobody has touched,
   * as when the app starts or the language changes. An edited design, or one
   * with a saved copy, is left as it is.
   */
  reseed(): void;
}

const clean = (spec: LabelSpec) => sanitizeSpec(spec, FONT_IDS);

/** A fresh design for the language in use, with the note of what was put in it. */
const fresh = () => {
  const seed = freshSeed();
  return { spec: clean(seededSpec(seed)), seed };
};

export const SHAPE_MISSING_NOTICE: Notice = { key: 'notices.shapeMissing' };

/**
 * Where the design is kept in the browser. Deliberately not derived from the product name, so a rename keeps saved work.
 * index.html reads the theme from this key before the app starts: change the two together.
 */
export const STORE_KEY = 'tag-generator:v1';

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      spec: defaultSpec(),
      seed: null,
      shapeMemory: {},
      holeBeforePreset: null,
      designId: null,
      notice: null,
      batch: { enabled: false, raw: '' },
      theme: 'light',
      colours: { plate: null, text: null },
      exportFormat: '3mf',

      setShape: (id) =>
        set((s) => {
          if (id === s.spec.shape.id) return s;
          const artwork = artworkOf(id);
          if (artwork) touchArtwork(artwork.id);
          const shapeMemory = { ...s.shapeMemory, [s.spec.shape.id]: s.spec.shape.params };
          const params = shapeMemory[id] ?? defaultParams(id);
          const anchors = getShape(id).holeAnchors;
          const anchor = anchors.includes(s.spec.hole.anchor) ? s.spec.hole.anchor : (anchors[0] ?? s.spec.hole.anchor);
          let hole = { ...s.spec.hole, anchor };
          let holeBeforePreset = s.holeBeforePreset;
          // Leaving a shape that switched its own loop on: put the hole back as it was, unless the user changed it since.
          const left = getShape(s.spec.shape.id).defaultHole;
          if (left && holeBeforePreset) {
            if (hole.enabled === left.enabled && hole.style === left.style) hole = { ...hole, ...holeBeforePreset };
            holeBeforePreset = null;
          }
          // A shape made to hang switches its loop on the first time it is picked; after that the user's choice stands.
          const preset = shapeMemory[id] ? undefined : getShape(id).defaultHole;
          if (preset) {
            holeBeforePreset = { enabled: hole.enabled, style: hole.style };
            hole = { ...hole, ...preset };
          }
          return { shapeMemory, holeBeforePreset, spec: clean({ ...s.spec, shape: { id, params }, hole }) };
        }),
      setShapeParam: (key, value) =>
        set((s) => ({ spec: clean({ ...s.spec, shape: { ...s.spec.shape, params: { ...s.spec.shape.params, [key]: value } } }) })),
      setThickness: (value) => set((s) => ({ spec: clean({ ...s.spec, thickness: value }) })),
      setText: (patch) => set((s) => ({ spec: clean({ ...s.spec, text: { ...s.spec.text, ...patch } }) })),
      setHole: (patch) => set((s) => ({ spec: clean({ ...s.spec, hole: { ...s.spec.hole, ...patch } }) })),
      setBorder: (patch) => set((s) => ({ spec: clean({ ...s.spec, border: { ...s.spec.border, ...patch } }) })),
      setMirror: (value) => set((s) => ({ spec: { ...s.spec, mirror: value } })),
      setBackWatermark: (value) => set((s) => ({ spec: { ...s.spec, backWatermark: value } })),
      setBatch: (patch) => set((s) => ({ batch: { ...s.batch, ...patch } })),
      loadSpec: (input) => set({ spec: sanitizeSpec(input, FONT_IDS) }),
      loadDocument: (input, options) => {
        const parsed = parseDocument(input, FONT_IDS);
        if (!parsed.ok) return parsed;
        const { colours, artwork } = parsed.document;
        let { spec } = parsed.document;
        if (artwork) {
          // The shape may be filed under another id than the file gave it; the design follows it there.
          const id = registerArtwork(artwork);
          const kept = artworkOf(id) ?? artwork;
          for (const dropped of keepArtwork(kept, kept.id)) unregisterArtwork(customShapeId(dropped));
          spec = clean({ ...spec, shape: { ...spec.shape, id } });
        }
        // A batch would show its own texts in place of the one that was just opened.
        set((s) => ({
          spec,
          colours,
          designId: options?.designId ?? null,
          holeBeforePreset: null,
          batch: { ...s.batch, enabled: false },
          notice: parsed.shapeMissing ? SHAPE_MISSING_NOTICE : null,
        }));
        return parsed;
      },
      setDesignId: (designId) => set({ designId }),
      setNotice: (notice) => set({ notice: typeof notice === 'string' ? { text: notice } : notice }),
      setColour: (part, value) => set((s) => ({ colours: { ...s.colours, [part]: hexColour(value) } })),
      setExportFormat: (exportFormat) => set({ exportFormat }),
      toggleTheme: () => set((s) => ({ theme: s.theme === 'light' ? 'dark' : 'light' })),
      reset: () => set({ ...fresh(), shapeMemory: {}, holeBeforePreset: null, designId: null, notice: null, batch: { enabled: false, raw: '' }, colours: { plate: null, text: null } }),
      reseed: () => {
        const { spec, seed, designId } = get();
        if (designId !== null || !isFreshSpec(spec, seed)) return;
        const next = fresh();
        // Nothing to do, and nothing to write to storage, when it is already in place.
        if (JSON.stringify(next.spec) !== JSON.stringify(spec) || JSON.stringify(next.seed) !== JSON.stringify(seed)) set(next);
      },
    }),
    {
      name: STORE_KEY,
      partialize: ({ spec, seed, shapeMemory, holeBeforePreset, designId, batch, theme, colours, exportFormat }) => ({ spec, seed, shapeMemory, holeBeforePreset, designId, batch, theme, colours, exportFormat }),
      merge: (saved, current) => {
        const s = (saved ?? {}) as Partial<AppState>;
        const spec = sanitizeSpec(s.spec, FONT_IDS);
        const savedShape: unknown = s.spec?.shape?.id;
        return {
          ...current,
          spec,
          seed: cleanSeed(s.seed),
          designId: typeof s.designId === 'string' && s.designId.length > 0 && s.designId.length <= 64 ? s.designId : null,
          notice: typeof savedShape === 'string' && isCustomShapeId(savedShape) && spec.shape.id !== savedShape ? SHAPE_MISSING_NOTICE : null,
          shapeMemory: typeof s.shapeMemory === 'object' && s.shapeMemory ? s.shapeMemory : {},
          holeBeforePreset: s.holeBeforePreset
            ? { enabled: s.holeBeforePreset.enabled === true, style: s.holeBeforePreset.style === 'loop' ? 'loop' : 'inside' }
            : null,
          batch: {
            enabled: s.batch?.enabled === true,
            raw: typeof s.batch?.raw === 'string' ? s.batch.raw.slice(0, 20_000) : '',
          },
          theme: s.theme === 'dark' ? 'dark' : 'light',
          colours: { plate: hexColour(s.colours?.plate), text: hexColour(s.colours?.text) },
          exportFormat: s.exportFormat === 'stl' ? 'stl' : '3mf',
        };
      },
    },
  ),
);
