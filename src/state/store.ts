import { create } from 'zustand';
import type { Theme } from '../brand';
import { persist } from 'zustand/middleware';
import { FONT_IDS } from '../fonts/catalog';
import type { ExportFormat } from '../export/download';
import { hexColour, parseDocument, type DesignColours, type ParsedDocument } from '../model/document';
import { sanitizeSpec, type LabelSpec } from '../model/spec';
import { holdArtwork, keepArtwork } from '../shapes/custom';
import { artworkOf, customShapeId, defaultParams, getShape, isCustomShapeId, libraryCategoryOf, registerArtwork, unregisterArtwork } from '../shapes/registry';
import { FRESH_COLOURS, freshSpec, hasFreshColours, isFormerFreshSpec } from './fresh';

export type { Theme };

/**
 * Something to tell the visitor. The store's own notices are kept as a key
 * and worded when shown, because the store is restored before the language is
 * known; a notice from anywhere else arrives already worded.
 */
export type Notice = { text: string } | { key: 'notices.shapeMissing' };

export interface DesignOrigin {
  id: string;
  name: string;
  author: string;
}

/** What the open design began as. `first` is the one everybody finds on their first visit. */
const STARTS = ['first', 'blank', 'preset', 'home', 'gallery', 'ai', 'saved', 'shared', 'file'] as const;
export type StartedFrom = (typeof STARTS)[number];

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
  /** The design as it was opened, started or last saved: anything else is work that could be lost. */
  baseline: string;
  /** The gallery design this one started from. */
  origin: DesignOrigin | null;
  /** The preset this one started from. */
  preset: string | null;
  startedFrom: StartedFrom;
  /** Something the user should be told, such as why a file could not be opened. Not saved. */
  notice: Notice | null;

  setShape(id: string): void;
  setShapeParam(key: string, value: number): void;
  setThickness(value: number): void;
  /** Whether the tag has a plate. */
  setBase(value: boolean): void;
  setText(patch: Partial<LabelSpec['text']>): void;
  setHole(patch: Partial<LabelSpec['hole']>): void;
  setBorder(patch: Partial<LabelSpec['border']>): void;
  setMirror(value: boolean): void;
  setBack(patch: Partial<Omit<LabelSpec['back'], 'text' | 'qr'>>): void;
  setBackText(patch: Partial<LabelSpec['back']['text']>): void;
  setBackQr(patch: Partial<LabelSpec['back']['qr']>): void;
  setBatch(patch: Partial<AppState['batch']>): void;
  /** Replaces the whole spec, e.g. from an import or a generated design. */
  loadSpec(input: unknown): void;
  /**
   * Replaces the design with a design document, such as the contents of a
   * design file. The input is untrusted. Nothing changes when it is refused.
   * Clears `designId` unless one is given (e.g. when opening a saved design).
   */
  loadDocument(input: unknown, options?: { designId?: string | null; origin?: DesignOrigin | null; from?: StartedFrom }): ParsedDocument;
  /** Begins a new design, such as from a preset or an AI drawing. */
  startTag(spec: LabelSpec, options?: { colours?: DesignColours; preset?: string | null; from?: StartedFrom }): void;
  setDesignId(id: string | null): void;
  /** The design has just been stored somewhere it can be had back from. */
  markSaved(): void;
  setNotice(notice: string | Notice | null): void;
  setColour(part: 'plate' | 'text', value: string): void;
  setExportFormat(format: ExportFormat): void;
  toggleTheme(): void;
  /** Starts over with a fresh design. */
  reset(): void;
}

/** Sees to it that a custom shape on the open tag is still there after a reload. A library shape is anyway. */
function holdShape(id: string): void {
  const artwork = isCustomShapeId(id) && libraryCategoryOf(id) === null ? artworkOf(id) : undefined;
  if (artwork) for (const dropped of holdArtwork(artwork)) unregisterArtwork(customShapeId(dropped));
}

const clean = (spec: LabelSpec) => sanitizeSpec(spec, FONT_IDS);

const markOf = (design: { spec: LabelSpec; colours: DesignColours }): string => JSON.stringify([design.spec, design.colours]);
const fresh = () => {
  const design = { spec: clean(freshSpec()), colours: FRESH_COLOURS };
  return { ...design, baseline: markOf(design) };
};

/** Whether the design holds changes that are nowhere else: opening another one over it would lose them. */
export const isEdited = (s: Pick<AppState, 'spec' | 'colours' | 'batch' | 'baseline'>): boolean => (s.batch.enabled && s.batch.raw.trim() !== '') || markOf(s) !== s.baseline;

function originFrom(input: unknown): DesignOrigin | null {
  const { id, name, author } = (input ?? {}) as Partial<Record<keyof DesignOrigin, unknown>>;
  return typeof id === 'string' && typeof name === 'string' && typeof author === 'string' ? { id, name, author } : null;
}

export const SHAPE_MISSING_NOTICE: Notice = { key: 'notices.shapeMissing' };

/**
 * Where the design is kept in the browser. Deliberately not derived from the product name, so a rename keeps saved work.
 * index.html reads the theme from this key before the app starts: change the two together.
 */
export const STORE_KEY = 'tag-generator:v1';

export const useStore = create<AppState>()(
  persist(
    (set) => ({
      ...fresh(),
      shapeMemory: {},
      holeBeforePreset: null,
      designId: null,
      origin: null,
      preset: null,
      startedFrom: 'first',
      notice: null,
      batch: { enabled: false, raw: '' },
      theme: 'light',
      exportFormat: '3mf',

      setShape: (id) =>
        set((s) => {
          if (id === s.spec.shape.id) return s;
          holdShape(id);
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
          // The colours of the fresh design were not picked by anyone, so a shape with colours of its own gets to show them.
          const colours = getShape(id).defaultColours && hasFreshColours(s.colours) ? { plate: null, text: null } : s.colours;
          return { shapeMemory, holeBeforePreset, colours, spec: clean({ ...s.spec, shape: { id, params }, hole }) };
        }),
      setShapeParam: (key, value) =>
        set((s) => ({ spec: clean({ ...s.spec, shape: { ...s.spec.shape, params: { ...s.spec.shape.params, [key]: value } } }) })),
      setThickness: (value) => set((s) => ({ spec: clean({ ...s.spec, thickness: value }) })),
      setBase: (value) => set((s) => ({ spec: clean({ ...s.spec, base: value }) })),
      setText: (patch) => set((s) => ({ spec: clean({ ...s.spec, text: { ...s.spec.text, ...patch } }) })),
      setHole: (patch) => set((s) => ({ spec: clean({ ...s.spec, hole: { ...s.spec.hole, ...patch } }) })),
      setBorder: (patch) => set((s) => ({ spec: clean({ ...s.spec, border: { ...s.spec.border, ...patch } }) })),
      setMirror: (value) => set((s) => ({ spec: { ...s.spec, mirror: value } })),
      setBack: (patch) => set((s) => ({ spec: clean({ ...s.spec, back: { ...s.spec.back, ...patch } }) })),
      setBackText: (patch) => set((s) => ({ spec: clean({ ...s.spec, back: { ...s.spec.back, text: { ...s.spec.back.text, ...patch } } }) })),
      setBackQr: (patch) => set((s) => ({ spec: clean({ ...s.spec, back: { ...s.spec.back, qr: { ...s.spec.back.qr, ...patch } } }) })),
      setBatch: (patch) => set((s) => ({ batch: { ...s.batch, ...patch } })),
      loadSpec: (input) => set({ spec: sanitizeSpec(input, FONT_IDS) }),
      loadDocument: (input, options) => {
        const parsed = parseDocument(input, FONT_IDS);
        if (!parsed.ok) return parsed;
        const { colours, artwork } = parsed.document;
        let { spec } = parsed.document;
        // A library shape is in the picker already, so it does not go under "My shapes" as well.
        const inLibrary = libraryCategoryOf(spec.shape.id) !== null && artworkOf(spec.shape.id)?.svg === artwork?.svg;
        if (artwork && !inLibrary) {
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
          baseline: markOf({ spec, colours }),
          designId: options?.designId ?? null,
          origin: options?.origin ?? null,
          preset: null,
          startedFrom: options?.from ?? 'file',
          holeBeforePreset: null,
          batch: { ...s.batch, enabled: false },
          notice: parsed.shapeMissing ? SHAPE_MISSING_NOTICE : null,
        }));
        return parsed;
      },
      startTag: (input, options) =>
        set((s) => {
          holdShape(input.shape.id);
          const design = { spec: clean(input), colours: options?.colours ?? { plate: null, text: null } };
          return { ...design, baseline: markOf(design), designId: null, origin: null, preset: options?.preset ?? null, startedFrom: options?.from ?? 'blank', holeBeforePreset: null, notice: null, batch: { ...s.batch, enabled: false } };
        }),
      setDesignId: (designId) => set({ designId }),
      markSaved: () => set((s) => ({ baseline: markOf(s) })),
      setNotice: (notice) => set({ notice: typeof notice === 'string' ? { text: notice } : notice }),
      setColour: (part, value) => set((s) => ({ colours: { ...s.colours, [part]: hexColour(value) } })),
      setExportFormat: (exportFormat) => set({ exportFormat }),
      toggleTheme: () => set((s) => ({ theme: s.theme === 'light' ? 'dark' : 'light' })),
      reset: () => set({ ...fresh(), shapeMemory: {}, holeBeforePreset: null, designId: null, origin: null, preset: null, startedFrom: 'first', notice: null, batch: { enabled: false, raw: '' } }),
    }),
    {
      name: STORE_KEY,
      partialize: ({ spec, shapeMemory, holeBeforePreset, designId, baseline, origin, preset, startedFrom, batch, theme, colours, exportFormat }) => ({
        spec,
        shapeMemory,
        holeBeforePreset,
        designId,
        baseline,
        origin,
        preset,
        startedFrom,
        batch,
        theme,
        colours,
        exportFormat,
      }),
      merge: (saved, current) => {
        if (!saved) return current;
        const s = saved as Partial<AppState> & { seed?: unknown };
        const spec = sanitizeSpec(s.spec, FONT_IDS);
        const colours = { plate: hexColour(s.colours?.plate), text: hexColour(s.colours?.text) };
        const designId = typeof s.designId === 'string' && s.designId.length > 0 && s.designId.length <= 64 ? s.designId : null;
        const savedShape: unknown = s.spec?.shape?.id;
        const shapeMissing = typeof savedShape === 'string' && isCustomShapeId(savedShape) && spec.shape.id !== savedShape;
        const inUse = designId !== null || shapeMissing || colours.plate !== null || colours.text !== null || Boolean(s.batch?.raw);
        const untouched = !inUse && isFormerFreshSpec(spec, s.seed);
        return {
          ...current,
          // A design from before there was a baseline counts as edited, unless it is the one everybody starts with.
          ...(untouched ? fresh() : { spec, colours, baseline: typeof s.baseline === 'string' ? s.baseline : current.baseline }),
          designId,
          origin: originFrom(s.origin),
          preset: typeof s.preset === 'string' ? s.preset : null,
          startedFrom: STARTS.find((start) => start === s.startedFrom) ?? 'first',
          notice: shapeMissing ? SHAPE_MISSING_NOTICE : null,
          shapeMemory: typeof s.shapeMemory === 'object' && s.shapeMemory ? s.shapeMemory : {},
          holeBeforePreset: s.holeBeforePreset
            ? { enabled: s.holeBeforePreset.enabled === true, style: s.holeBeforePreset.style === 'loop' ? 'loop' : 'inside' }
            : null,
          batch: {
            enabled: s.batch?.enabled === true,
            raw: typeof s.batch?.raw === 'string' ? s.batch.raw.slice(0, 20_000) : '',
          },
          theme: s.theme === 'dark' ? 'dark' : 'light',
          exportFormat: s.exportFormat === 'stl' ? 'stl' : '3mf',
        };
      },
    },
  ),
);
