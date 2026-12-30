import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { buildLabel } from '../model/build';
import { useTypeface } from '../state/hooks';
import { tagFromDrawing } from '../state/opening';
import { useStore } from '../state/store';
import { partColour } from '../viewer/palette';
import { Viewer } from '../viewer/Viewer';

/** A drawing as the tag it would become in the Workshop. */
export default function DrawingOnTag({ shapeId, room, preset }: { shapeId: string; room: boolean; preset: string | null }) {
  const { t } = useTranslation();
  const theme = useStore((s) => s.theme);
  const spec = useMemo(() => tagFromDrawing(shapeId, room, preset), [shapeId, room, preset]);
  const { font } = useTypeface(spec.text.font);
  const model = useMemo(() => buildLabel(spec, font), [spec, font]);
  return (
    <Viewer
      model={model}
      theme={theme}
      plateColour={partColour(theme, 'plate', null)}
      textColour={partColour(theme, 'text', null)}
      labels={{ canvas: t('viewer.canvasLabel'), reset: t('viewer.reset'), noWebgl: t('viewer.noWebgl') }}
    />
  );
}
