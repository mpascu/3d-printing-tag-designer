import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { FONT_IDS } from '../fonts/catalog';
import type { ExportFormat } from '../export/download';
import { defaultSpec, sanitizeSpec, type LabelSpec } from '../model/spec';
import { defaultParams, getShape } from '../shapes/registry';

export type Theme = 'light' | 'dark';

interface AppState {
  spec: LabelSpec;
  /** Last-used dimensions per shape, so switching back restores them. */
  shapeMemory: Record<string, Record<string, number>>;
  batch: { enabled: boolean; raw: string };
  theme: Theme;
  /** Preview colours picked by the user; null means the theme's default. */
  colours: { plate: string | null; text: string | null };
  exportFormat: ExportFormat;

  setShape(id: string): void;
  setShapeParam(key: string, value: number): void;
  setThickness(value: number): void;
  setText(patch: Partial<LabelSpec['text']>): void;
  setHole(patch: Partial<LabelSpec['hole']>): void;
  setBorder(patch: Partial<LabelSpec['border']>): void;
  setMirror(value: boolean): void;
  setBatch(patch: Partial<AppState['batch']>): void;
  /** Replaces the whole spec, e.g. from an import or a generated design. */
  loadSpec(input: unknown): void;
  setColour(part: 'plate' | 'text', value: string): void;
  setExportFormat(format: ExportFormat): void;
  toggleTheme(): void;
  reset(): void;
}

const clean = (spec: LabelSpec) => sanitizeSpec(spec, FONT_IDS);

/** A six-digit hex colour, or null for anything else. */
const hexColour = (value: unknown): string | null =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;

export const useStore = create<AppState>()(
  persist(
    (set) => ({
      spec: defaultSpec(),
      shapeMemory: {},
      batch: { enabled: false, raw: '' },
      theme: 'light',
      colours: { plate: null, text: null },
      exportFormat: '3mf',

      setShape: (id) =>
        set((s) => {
          if (id === s.spec.shape.id) return s;
          const shapeMemory = { ...s.shapeMemory, [s.spec.shape.id]: s.spec.shape.params };
          const params = shapeMemory[id] ?? defaultParams(id);
          const anchors = getShape(id).holeAnchors;
          const anchor = anchors.includes(s.spec.hole.anchor) ? s.spec.hole.anchor : (anchors[0] ?? s.spec.hole.anchor);
          return { shapeMemory, spec: clean({ ...s.spec, shape: { id, params }, hole: { ...s.spec.hole, anchor } }) };
        }),
      setShapeParam: (key, value) =>
        set((s) => ({ spec: clean({ ...s.spec, shape: { ...s.spec.shape, params: { ...s.spec.shape.params, [key]: value } } }) })),
      setThickness: (value) => set((s) => ({ spec: clean({ ...s.spec, thickness: value }) })),
      setText: (patch) => set((s) => ({ spec: clean({ ...s.spec, text: { ...s.spec.text, ...patch } }) })),
      setHole: (patch) => set((s) => ({ spec: clean({ ...s.spec, hole: { ...s.spec.hole, ...patch } }) })),
      setBorder: (patch) => set((s) => ({ spec: clean({ ...s.spec, border: { ...s.spec.border, ...patch } }) })),
      setMirror: (value) => set((s) => ({ spec: { ...s.spec, mirror: value } })),
      setBatch: (patch) => set((s) => ({ batch: { ...s.batch, ...patch } })),
      loadSpec: (input) => set({ spec: sanitizeSpec(input, FONT_IDS) }),
      setColour: (part, value) => set((s) => ({ colours: { ...s.colours, [part]: hexColour(value) } })),
      setExportFormat: (exportFormat) => set({ exportFormat }),
      toggleTheme: () => set((s) => ({ theme: s.theme === 'light' ? 'dark' : 'light' })),
      reset: () => set({ spec: defaultSpec(), shapeMemory: {}, batch: { enabled: false, raw: '' }, colours: { plate: null, text: null } }),
    }),
    {
      // Deliberately not derived from the product name, so a rename keeps saved work.
      name: 'tag-generator:v1',
      partialize: ({ spec, shapeMemory, batch, theme, colours, exportFormat }) => ({ spec, shapeMemory, batch, theme, colours, exportFormat }),
      merge: (saved, current) => {
        const s = (saved ?? {}) as Partial<AppState>;
        return {
          ...current,
          spec: sanitizeSpec(s.spec, FONT_IDS),
          shapeMemory: typeof s.shapeMemory === 'object' && s.shapeMemory ? s.shapeMemory : {},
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
