import { useStore } from '../state/store';
import { partColour, type ModelPart } from '../viewer/palette';

const PARTS: { part: ModelPart; label: string }[] = [
  { part: 'plate', label: 'Plate' },
  { part: 'text', label: 'Text' },
];

/**
 * Colour swatches for the model, to try out filament colours. The picks are
 * shown in the preview and saved in 3MF downloads; STL files carry no colour.
 */
export function ColourPickers({ showText }: { showText: boolean }) {
  const theme = useStore((s) => s.theme);
  const colours = useStore((s) => s.colours);
  const { setColour } = useStore.getState();

  return (
    <div className="viewer-colours" role="group" aria-label="Colours" title="Shown in the preview and saved in 3MF downloads. STL files do not store colour.">
      {PARTS.filter(({ part }) => part === 'plate' || showText).map(({ part, label }) => (
        <label key={part}>
          <input type="color" value={partColour(theme, part, colours[part])} onChange={(e) => setColour(part, e.target.value)} />
          {label}
        </label>
      ))}
    </div>
  );
}
