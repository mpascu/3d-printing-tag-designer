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

export function useTypeface(id: string | null): FontState {
  const [state, setState] = useState<FontState & { id: string | null }>({ id, font: null, loading: id !== null, error: null });
  useEffect(() => {
    if (id === null) {
      setState({ id: null, font: null, loading: false, error: null });
      return;
    }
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
  const needBackFont = spec.backWatermark && spec.text.font !== 'poppins';
  const backFontState = useTypeface(needBackFont ? 'poppins' : null);
  const backFont = needBackFont ? backFontState.font : font.font;

  return useMemo(() => {
    if (!batchState.enabled) return { model: buildLabel(spec, font.font, { backFont }), font, batch: null };
    const { entries, truncated } = parseBatch(raw);
    const fit = font.font ? batchScale(spec, font.font, entries) : { scale: 1, tightest: null };
    // Show the entry that needs the smallest text; the rest will only look roomier.
    const model = buildLabel(spec, font.font, { text: fit.tightest ?? entries[0] ?? '', maxTextScale: fit.scale, backFont });
    return { model, font, batch: { entries, truncated, ...fit } };
  }, [spec, raw, batchState.enabled, font, backFont]);
}
