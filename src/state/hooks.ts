import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { loadTypeface } from '../fonts/loader';
import type { Typeface } from '../fonts/typeface';
import { batchScale, buildLabel, type LabelModel } from '../model/build';
import { parseBatch } from '../model/text';
import { useStore } from './store';

export interface FontState {
  font: Typeface | null;
  loading: boolean;
  error: string | null;
}

export function useTypeface(id: string): FontState {
  const [state, setState] = useState<FontState & { id: string }>({ id, font: null, loading: true, error: null });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, id, loading: true, error: null }));
    loadTypeface(id).then(
      (font) => live && setState({ id, font, loading: false, error: null }),
      (err: unknown) => live && setState({ id, font: null, loading: false, error: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      live = false;
    };
  }, [id]);
  return state;
}

export interface Preview {
  model: LabelModel;
  font: FontState;
  /** Batch mode only: what is being exported and how it was sized. */
  batch: { entries: string[]; truncated: boolean; scale: number; tightest: string | null } | null;
}

/** The model shown in the viewer, rebuilt whenever the design changes. */
export function usePreview(): Preview {
  const liveSpec = useStore((s) => s.spec);
  const batchState = useStore((s) => s.batch);
  // Lets typing and slider drags stay responsive while a heavy model rebuilds.
  const spec = useDeferredValue(liveSpec);
  const raw = useDeferredValue(batchState.raw);
  const font = useTypeface(spec.text.font);

  return useMemo(() => {
    if (!batchState.enabled) return { model: buildLabel(spec, font.font), font, batch: null };
    const { entries, truncated } = parseBatch(raw);
    const fit = font.font ? batchScale(spec, font.font, entries) : { scale: 1, tightest: null };
    // Show the entry that needs the smallest text; the rest will only look roomier.
    const model = buildLabel(spec, font.font, { text: fit.tightest ?? entries[0] ?? '', maxTextScale: fit.scale });
    return { model, font, batch: { entries, truncated, ...fit } };
  }, [spec, raw, batchState.enabled, font]);
}
