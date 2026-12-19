import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import posthog from 'posthog-js';
import { connected } from '../backend/mode';
import type { HoleAnchor } from '../geometry/fit';
import { frameOf } from '../model/build';
import { LIMITS, MAX_TEXT_LENGTH, type TextAlign, type TextMode } from '../model/spec';
import { BATCH_LIMIT } from '../model/text';
import { forgetArtwork } from '../shapes/custom';
import {
  artworkOf,
  customShapesVersion,
  getShape,
  libraryCategoryOf,
  listCustomShapes,
  listLibraryShapes,
  listShapes,
  registerArtwork,
  shapeIcon,
  subscribeCustomShapes,
  unregisterArtwork,
} from '../shapes/registry';
import type { ShapeDefinition } from '../shapes/types';
import type { Preview } from '../state/hooks';
import { useStore } from '../state/store';
import { collapseSections, NumberField, Section, Segmented, Switch } from './controls';
import { FontPicker } from './FontPicker';

const ICON = 32;
/** Connected-mode AI shape generator panel. Static builds leave it out. */
const AiShapePanel = import.meta.env.VITE_API_URL ? lazy(() => import('./AiShapePanel')) : null;

type ShapeCategory = 'geometric' | 'labels' | 'objects' | 'custom' | 'ai';

const SHAPE_CATEGORIES: { id: ShapeCategory; label: string }[] = [
  { id: 'geometric', label: 'Geometric' },
  { id: 'labels', label: 'Text Labels' },
  { id: 'objects', label: 'Objects' },
  { id: 'custom', label: 'My shapes' },
  { id: 'ai', label: 'AI Creator' },
];

const LABEL_SHAPE_IDS = new Set(['contour', 'tag', 'stake']);

function categoryOfShape(id: string): Exclude<ShapeCategory, 'ai'> {
  const libCat = libraryCategoryOf(id);
  if (libCat) return libCat;
  if (LABEL_SHAPE_IDS.has(id)) return 'labels';
  const group = getShape(id).group;
  if (group === 'basic' || group === 'geometric') return 'geometric';
  if (group === 'custom') return 'custom';
  return 'objects';
}

export function ShapePanel() {
  const posthogEnabled = Boolean(import.meta.env.VITE_POSTHOG_KEY && import.meta.env.VITE_POSTHOG_HOST);
  const shape = useStore((s) => s.spec.shape);
  const thickness = useStore((s) => s.spec.thickness);
  const { setShape, setShapeParam, setThickness } = useStore.getState();
  const def = getShape(shape.id);
  const [category, setCategory] = useState<ShapeCategory>(() => categoryOfShape(shape.id));

  useEffect(() => {
    const next = categoryOfShape(shape.id);
    // Keep the user on the AI tab right after generating or picking a saved AI shape.
    setCategory((cur) => (cur === 'ai' && next === 'custom' ? 'ai' : next));
  }, [shape.id]);

  // Redrawn when a custom shape is added or removed, which the design itself does not show.
  useSyncExternalStore(subscribeCustomShapes, customShapesVersion);
  const customShapes = listCustomShapes();
  // The AI tab needs a backend, and the custom tab something to show.
  const categories = SHAPE_CATEGORIES.filter((cat) => (cat.id !== 'ai' || connected) && (cat.id !== 'custom' || customShapes.length > 0));
  const activeCategory: ShapeCategory = category === 'custom' && customShapes.length === 0 ? 'geometric' : category;

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  /**
   * Takes a shape out of "My shapes". A saved AI shape is un-saved on the
   * backend, or the next sync would list it again; it stays under "AI Creator".
   * The design on screen keeps a shape it is using until another one is picked.
   */
  const onDeleteCustom = async (s: ShapeDefinition) => {
    const record = artworkOf(s.id);
    if (!record || deletingId) return;
    setDeletingId(s.id);
    setDeleteError(null);
    try {
      let generated = false;
      if (connected) {
        const { listKeptArtworks, unkeepGeneratedArtwork } = await import('../backend/client');
        generated = (await listKeptArtworks()).some((item) => item.id === record.id);
        if (generated) await unkeepGeneratedArtwork(record.id);
      }
      forgetArtwork(record.id);
      if (generated || useStore.getState().spec.shape.id === s.id) registerArtwork(record, { listed: false });
      else unregisterArtwork(s.id);
      if (posthogEnabled) posthog.capture('custom_shape_deleted', { generated });
    } catch (err) {
      setDeleteError(err instanceof Error && err.message ? err.message : 'Could not delete this shape. Please try again.');
    } finally {
      setDeletingId(null);
    }
  };

  const shapesInCategory =
    activeCategory === 'ai'
      ? []
      : activeCategory === 'custom'
        ? customShapes
        : [...listShapes().filter((s) => categoryOfShape(s.id) === activeCategory), ...listLibraryShapes(activeCategory)];

  return (
    <Section title="Shape" step={1}>
      <div className="shape-tabs" role="tablist" aria-label="Shape category">
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            role="tab"
            aria-selected={activeCategory === cat.id}
            className={[cat.id === 'ai' ? 'tab-ai' : '', activeCategory === cat.id ? 'active' : ''].filter(Boolean).join(' ')}
            onClick={() => {
              setCategory(cat.id);
              // The AI creator needs the room: the panels below it step aside.
              if (cat.id === 'ai') collapseSections('details');
            }}
          >
            {cat.id === 'ai' && (
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M6.5 1.5l1.3 3.7 3.7 1.3-3.7 1.3-1.3 3.7-1.3-3.7L1.5 6.5l3.7-1.3ZM12.5 9l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7Z" />
              </svg>
            )}
            <span>{cat.label}</span>
          </button>
        ))}
      </div>

      {activeCategory === 'ai' && AiShapePanel ? (
        <Suspense fallback={<p className="hint">Loading…</p>}>
          <AiShapePanel />
        </Suspense>
      ) : (
        <>
          <div className="shape-grid" role="radiogroup" aria-label="Shape">
            {shapesInCategory.map((s) => {
              const tile = (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={s.id === shape.id}
                  className={s.id === shape.id ? 'active' : ''}
                  onClick={() => {
                    setShape(s.id);
                    if (posthogEnabled) posthog.capture('shape_selected', { shape_id: s.id });
                  }}
                >
                  <svg viewBox={`0 0 ${ICON} ${ICON}`} aria-hidden="true">
                    <path d={shapeIcon(s.id, ICON)} />
                  </svg>
                  <span>{s.name}</span>
                </button>
              );
              if (activeCategory !== 'custom') return tile;
              return (
                <div key={s.id} className="shape-tile">
                  {tile}
                  <button
                    type="button"
                    className="shape-delete"
                    disabled={deletingId !== null}
                    aria-label={`Delete ${s.name}`}
                    title="Delete from My shapes"
                    onClick={() => void onDeleteCustom(s)}
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M4 4l8 8M12 4l-8 8" />
                    </svg>
                  </button>
                </div>
              );
            })}
          </div>
          {activeCategory === 'custom' && deleteError && (
            <p className="hint warning" role="alert">
              {deleteError}
            </p>
          )}
          {def.hint && <p className="hint">{def.hint}</p>}
          {def.params.map((p) => (
            <NumberField
              key={`${shape.id}:${p.key}`}
              label={p.label}
              value={shape.params[p.key]}
              min={p.min}
              max={p.max}
              step={p.step}
              unit={p.unit ?? 'mm'}
              onChange={(v) => setShapeParam(p.key, v)}
            />
          ))}
          <NumberField label="Thickness" value={thickness} {...LIMITS.thickness} onChange={setThickness} />
        </>
      )}
    </Section>
  );
}

const MODES: { value: TextMode; label: string }[] = [
  { value: 'raised', label: 'Raised' },
  { value: 'inlay', label: 'Inlay' },
  { value: 'engraved', label: 'Engraved' },
];
const MODE_HINT: Record<TextMode, string> = {
  raised: 'Text stands up from the plate. Prints in one colour; swap filament at the text layer for two.',
  inlay: 'Text sits flush in the surface as a separate part, for multi-colour printers.',
  engraved: 'Text is cut into the plate.',
};
const HEIGHT_LABEL: Record<TextMode, string> = { raised: 'Text height', inlay: 'Inlay depth', engraved: 'Engraving depth' };
const ALIGNS: { value: TextAlign; label: string }[] = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Centre' },
  { value: 'right', label: 'Right' },
];

export function TextPanel({ preview }: { preview: Preview }) {
  const posthogEnabled = Boolean(import.meta.env.VITE_POSTHOG_KEY && import.meta.env.VITE_POSTHOG_HOST);
  const text = useStore((s) => s.spec.text);
  const batch = useStore((s) => s.batch);
  // On a full circle or oval, text is always centred, so the control is hidden.
  const alignable = useStore((s) => getShape(s.spec.shape.id).wrap !== undefined || frameOf(s.spec).area?.round !== true);
  // A tag cut around its text has no spare room to pad or shift the text in.
  const wraps = useStore((s) => getShape(s.spec.shape.id).wrap !== undefined);
  const { setText, setBatch } = useStore.getState();
  const info = preview.batch;

  return (
    <Section title="Text" step={2} collapseGroup="details">
      <Segmented
        label="Make"
        value={batch.enabled ? 'batch' : 'single'}
        options={[
          { value: 'single', label: 'One tag' },
          { value: 'batch', label: 'A batch' },
        ]}
        onChange={(v) => {
          const batchEnabled = v === 'batch';
          setBatch({ enabled: batchEnabled });
          if (posthogEnabled) posthog.capture('batch_mode_changed', { batch_enabled: batchEnabled });
        }}
      />
      {batch.enabled ? (
        <div className="field">
          <label htmlFor="batch-text">Tag texts</label>
          <textarea
            id="batch-text"
            rows={4}
            value={batch.raw}
            placeholder={'Salt, Pepper, Paprika | smoked\nGarage // Tools'}
            onChange={(e) => setBatch({ raw: e.target.value })}
          />
          <p className="hint">
            One tag per comma or line, up to {BATCH_LIMIT}.{' '}
            {wraps ? 'Each tag is cut to fit its own text.' : 'Every tag gets the same text size, set by the longest one.'}
          </p>
          {info && info.entries.length > 0 && (
            <p className="hint strong" role="status">
              {info.entries.length} {info.entries.length === 1 ? 'tag' : 'tags'}
              {info.truncated ? ` (only the first ${BATCH_LIMIT} are used)` : ''}.
              {info.tightest && preview.model.textSize && !wraps
                ? ` Text is ${preview.model.textSize.toFixed(1)} mm, sized to fit “${info.tightest}”.`
                : ''}
            </p>
          )}
        </div>
      ) : (
        <div className="field">
          <label htmlFor="label-text">Tag text</label>
          <input
            id="label-text"
            type="text"
            value={text.content}
            maxLength={MAX_TEXT_LENGTH}
            placeholder="Title | Subtitle"
            onChange={(e) => setText({ content: e.target.value })}
          />
        </div>
      )}
      <p className="hint">
        Add a small second line with <code>|</code> or a full-size one with <code>//</code>.
      </p>

      <div className="field">
        <label htmlFor="font">Font</label>
        <FontPicker
          id="font"
          value={text.font}
          activeFont={preview.font.font}
          onChange={(fontId) => {
            setText({ font: fontId });
            if (posthogEnabled) posthog.capture('font_selected', { font_id: fontId });
          }}
        />
        {preview.font.error && (
          <p className="hint warning" role="alert">
            {preview.font.error}
          </p>
        )}
      </div>

      <NumberField
        label="Text size"
        value={text.size}
        {...LIMITS.textSize}
        onChange={(v) => setText({ size: v })}
        hint={
          preview.model.textShrunk && preview.model.textSize
            ? `Shrunk to ${preview.model.textSize.toFixed(1)} mm to fit the tag.`
            : undefined
        }
      />
      <Segmented
        label="Style"
        value={text.mode}
        options={MODES}
        onChange={(v) => {
          setText({ mode: v });
          if (posthogEnabled) posthog.capture('text_style_selected', { text_style: v });
        }}
        hint={MODE_HINT[text.mode]}
      />
      <NumberField label={HEIGHT_LABEL[text.mode]} value={text.height} {...LIMITS.textHeight} onChange={(v) => setText({ height: v })} />
      {alignable && <Segmented label="Align" value={text.align} options={ALIGNS} onChange={(v) => setText({ align: v })} />}
      {!wraps && (
        <>
          <NumberField label="Side padding" value={text.padding} {...LIMITS.padding} onChange={(v) => setText({ padding: v })} />
          <NumberField label="Move up / down" value={text.offsetY} {...LIMITS.offsetY} onChange={(v) => setText({ offsetY: v })} />
        </>
      )}
    </Section>
  );
}

const ANCHOR_LABEL: Record<HoleAnchor, string> = { left: 'Left', right: 'Right', top: 'Top', bottom: 'Bottom' };
const ANCHOR_ORDER: HoleAnchor[] = ['left', 'right', 'top', 'bottom'];

export function ExtrasPanel() {
  const posthogEnabled = Boolean(import.meta.env.VITE_POSTHOG_KEY && import.meta.env.VITE_POSTHOG_HOST);
  const shapeId = useStore((s) => s.spec.shape.id);
  const hole = useStore((s) => s.spec.hole);
  const border = useStore((s) => s.spec.border);
  const mirror = useStore((s) => s.spec.mirror);
  const backWatermark = useStore((s) => s.spec.backWatermark);
  const { setHole, setBorder, setMirror, setBackWatermark } = useStore.getState();
  const def = getShape(shapeId);
  const canHole = def.holeAnchors.length > 0;
  const canBorder = def.border !== false;
  const holeOptions = ANCHOR_ORDER.filter((a) => def.holeAnchors.includes(a)).map((a) => ({ value: a, label: ANCHOR_LABEL[a] }));

  return (
    <Section title="Extras" step={3} collapseGroup="details">
      <Switch
        label="Mounting hole"
        checked={hole.enabled && canHole}
        disabled={!canHole}
        onChange={(v) => {
          setHole({ enabled: v });
          if (posthogEnabled) posthog.capture('mounting_hole_toggled', { enabled: v });
        }}
        hint={canHole ? undefined : `${def.name} tags have no room for a hole.`}
      />
      {hole.enabled && canHole && (
        <div className="sub-controls">
          {!def.wrap && (
            <Segmented
              label="Hole style"
              value={hole.style}
              options={[
                { value: 'inside', label: 'Inside the tag' },
                { value: 'loop', label: 'Loop outside' },
              ]}
              onChange={(v) => setHole({ style: v })}
            />
          )}
          <NumberField label="Hole diameter" value={hole.diameter} {...LIMITS.holeDiameter} onChange={(v) => setHole({ diameter: v })} />
          {holeOptions.length > 1 && (
            <Segmented
              label="Hole position"
              value={hole.anchor}
              options={holeOptions}
              onChange={(v) => setHole({ anchor: v })}
            />
          )}
        </div>
      )}

      <Switch
        label="Raised border"
        checked={border.enabled && canBorder}
        disabled={!canBorder}
        onChange={(v) => {
          setBorder({ enabled: v });
          if (posthogEnabled) posthog.capture('raised_border_toggled', { enabled: v });
        }}
        hint={canBorder ? undefined : `${def.name} tags are too narrow for a border.`}
      />
      {border.enabled && canBorder && (
        <div className="sub-controls">
          <NumberField label="Border width" value={border.width} {...LIMITS.borderWidth} onChange={(v) => setBorder({ width: v })} />
          <NumberField label="Border height" value={border.height} {...LIMITS.borderHeight} onChange={(v) => setBorder({ height: v })} />
          <Switch label="Match text colour" checked={border.matchTextColour} onChange={(v) => setBorder({ matchTextColour: v })} />
        </div>
      )}

      <Switch
        label="Mirror for stamps"
        checked={mirror}
        onChange={(v) => {
          setMirror(v);
          if (posthogEnabled) posthog.capture('stamp_mirror_toggled', { enabled: v });
        }}
        hint="Flips the tag left to right, so a stamp made from it prints readable text."
      />

      <Switch
        label="3dtag.app on back"
        checked={backWatermark}
        onChange={(v) => {
          setBackWatermark(v);
          if (posthogEnabled) posthog.capture('back_watermark_toggled', { enabled: v });
        }}
        hint="Inlays the website name flat into the underside of the plate."
      />
    </Section>
  );
}
