import { useTranslation } from 'react-i18next';
import { trackSetting } from '../analytics';
import { usePalette } from '../state/palette';
import { useStore } from '../state/store';
import { partColour, type ModelPart } from '../viewer/palette';

const PARTS: ModelPart[] = ['plate', 'text'];

/**
 * Colour swatches for the model, to try out filament colours. The picks are
 * shown in the preview and saved in 3MF downloads; STL files carry no colour.
 */
export function ColourPickers({ showText }: { showText: boolean }) {
  const { t } = useTranslation();
  const theme = useStore((s) => s.theme);
  usePalette((s) => s.palette);
  const colours = useStore((s) => s.colours);
  const shapeId = useStore((s) => s.spec.shape.id);
  const base = useStore((s) => s.spec.base);
  const { setColour } = useStore.getState();

  return (
    <div className="viewer-colours" data-tour="colours" role="group" aria-label={t('colours.label')} title={t('colours.hint')}>
      {PARTS.filter((part) => part === 'plate' ? base : showText || !base).map((part) => (
        <label key={part}>
          <input
            type="color"
            value={partColour(theme, part, colours[part], shapeId)}
            onChange={(e) => {
              setColour(part, e.target.value);
              trackSetting('colours', part);
            }}
          />
          {t(`colours.${part}`)}
        </label>
      ))}
    </div>
  );
}
