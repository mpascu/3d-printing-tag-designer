import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { loadTypeface } from '../fonts/loader';
import { missingGlyphs, type Typeface } from '../fonts/typeface';
import { batchScale, buildLabel, type LabelModel } from '../model/build';
import { parseBatch, parseLines } from '../model/text';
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
  /** Everything that will be drawn as text: the tag's own, or every tag's in a batch. */
  drawn: string;
  /** Characters of `drawn` that the font cannot draw, each once. Empty while the font is loading. */
  missing: string[];
  /** The same three for the text on the back. */
  back: { font: FontState; drawn: string; missing: string[] };
}

/** The words of some tag texts as they are drawn: without the separators between lines. */
const drawnText = (texts: string[]) => texts.flatMap((text) => parseLines(text).map((line) => line.text)).join(' ');


/** The model shown in the viewer, rebuilt whenever the design changes. */
export function usePreview(): Preview {
  const liveSpec = useStore((s) => s.spec);
  const batchState = useStore((s) => s.batch);
  // Lets typing and slider drags stay responsive while a heavy model rebuilds.
  const spec = useDeferredValue(liveSpec);
  const raw = useDeferredValue(batchState.raw);
  const font = useTypeface(spec.text.font);
  const backFontState = useTypeface(spec.back.text.enabled ? spec.back.text.font : null);
  const backFont = backFontState.font;

  return useMemo(() => {
    const lacking = (drawn: string) => ({ drawn, missing: font.font ? missingGlyphs(font.font, drawn) : [] });
    const backOf = (model: LabelModel) => ({ font: backFontState, drawn: drawnText([spec.back.text.content]), missing: model.back.missingGlyphs });
    if (!batchState.enabled) {
      const model = buildLabel(spec, font.font, { backFont });
      return { model, font, batch: null, ...lacking(drawnText([spec.text.content])), back: backOf(model) };
    }
    const { entries, truncated } = parseBatch(raw);
    const fit = font.font ? batchScale(spec, font.font, entries) : { scale: 1, tightest: null };
    // Show the entry that needs the smallest text; the rest will only look roomier.
    const model = buildLabel(spec, font.font, { text: fit.tightest ?? entries[0] ?? '', maxTextScale: fit.scale, backFont });
    return { model, font, batch: { entries, truncated, ...fit }, ...lacking(drawnText(entries)), back: backOf(model) };
  }, [spec, raw, batchState.enabled, font, backFontState]);
}
