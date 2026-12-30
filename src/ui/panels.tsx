import { useEffect, useState, useSyncExternalStore } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { track, trackSetting } from '../analytics';
import { connected } from '../backend/mode';
import { candidateFonts, findCoveringFont } from '../fonts/coverage';
import { loadTypeface } from '../fonts/loader';
import type { HoleAnchor } from '../geometry/fit';
import { formatNumber } from '../i18n/format';
import { paramLabel, shapeHint, shapeName } from '../i18n/text';
import { frameOf } from '../model/build';
import { LIMITS, MAX_QR_LENGTH, MAX_TEXT_LENGTH, type BackMode, type TextAlign, type TextMode } from '../model/spec';
import { BATCH_LIMIT } from '../model/text';
import { categoryOfShape, type ShapeCategory } from '../shapes/category';
import { forgetArtwork } from '../shapes/custom';
import {
  artworkOf,
  customShapesVersion,
  getShape,
  listCustomShapes,
  listLibraryShapes,
  listShapes,
  registerArtwork,
  shapeIcon,
  subscribeCustomShapes,
  unregisterArtwork,
} from '../shapes/registry';
import type { ShapeDefinition } from '../shapes/types';
import type { FontState, Preview } from '../state/hooks';
import { useStore } from '../state/store';
import { useView } from '../state/view';
import { changedCount, MoreSettings, NumberField, Section, Segmented, Switch } from './controls';
import { FontPicker } from './FontPicker';
import { onLink } from '../state/route';

const ICON = 32;

const SHAPE_TABS: ShapeCategory[] = ['geometric', 'labels', 'objects', 'custom'];
/** The dimensions that say how large a tag is. Any other of a shape's settings is under "More settings". */
const MAIN_PARAMS = new Set(['width', 'height', 'size', 'length', 'diameter']);

export function ShapePanel() {
  const { t } = useTranslation();
  const shape = useStore((s) => s.spec.shape);
  const thickness = useStore((s) => s.spec.thickness);
  const base = useStore((s) => s.spec.base);
  const { setShape, setShapeParam, setThickness, setBase } = useStore.getState();
  const def = getShape(shape.id);
  const [category, setCategory] = useState<ShapeCategory>(() => categoryOfShape(shape.id));

  useEffect(() => setCategory(categoryOfShape(shape.id)), [shape.id]);

  // Redrawn when a custom shape is added or removed, which the design itself does not show.
  useSyncExternalStore(subscribeCustomShapes, customShapesVersion);
  const customShapes = listCustomShapes();
  // Without a backend there is nothing to show under "My shapes" until a file brings one.
  const categories = SHAPE_TABS.filter((cat) => cat !== 'custom' || connected || customShapes.length > 0);
  const activeCategory: ShapeCategory = categories.includes(category) ? category : 'geometric';

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  /**
   * Takes a shape out of "My shapes". A saved AI shape is un-saved on the
   * backend, or the next sync would list it again; it stays in the AI Creator.
   * The design on screen keeps a shape it is using until another one is picked.
   */
  const onDeleteCustom = async (s: ShapeDefinition) => {
    const record = artworkOf(s.id);
    if (!record || deletingId) return;
    setDeletingId(s.id);
    setDeleteError(null);
    try {
      let generated = false;
      // Written out here, so that a build without a backend leaves this out.
      if (import.meta.env.VITE_API_URL) {
        const { listKeptArtworks, unkeepGeneratedArtwork } = await import('../backend/client');
        generated = (await listKeptArtworks()).some((item) => item.id === record.id);
        if (generated) await unkeepGeneratedArtwork(record.id);
      }
      forgetArtwork(record.id);
      if (generated || useStore.getState().spec.shape.id === s.id) registerArtwork(record, { listed: false });
      else unregisterArtwork(s.id);
      track('custom_shape_deleted', { generated });
    } catch (err) {
      setDeleteError(err instanceof Error && err.message ? err.message : t('shape.deleteFailed'));
    } finally {
      setDeletingId(null);
    }
  };

  const shapesInCategory =
    activeCategory === 'custom' ? customShapes : [...listShapes().filter((s) => categoryOfShape(s.id) === activeCategory), ...listLibraryShapes(activeCategory)];

  const slider = (p: ShapeDefinition['params'][number]) => (
    <NumberField
      key={`${shape.id}:${p.key}`}
      label={paramLabel(t, p.label)}
      value={shape.params[p.key]}
      min={p.min}
      max={p.max}
      step={p.step}
      unit={p.unit ?? 'mm'}
      onChange={(v) => {
        setShapeParam(p.key, v);
        trackSetting('shape', p.key);
      }}
    />
  );
  const main = def.params.filter((p) => MAIN_PARAMS.has(p.key));
  const rest = def.params.filter((p) => !MAIN_PARAMS.has(p.key));

  return (
    <Section title={t('shape.title')} step={1} tour="shape">
      <div className="shape-tabs" role="tablist" aria-label={t('shape.categoryLabel')}>
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={activeCategory === cat}
            className={activeCategory === cat ? 'active' : ''}
            onClick={() => {
              if (cat !== activeCategory) track('shape_tab_viewed', { tab: cat, previous_tab: activeCategory });
              setCategory(cat);
            }}
          >
            <span>{t(`shape.categories.${cat}`)}</span>
          </button>
        ))}
      </div>

      <div className="shape-grid" role="radiogroup" aria-label={t('shape.title')}>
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
                track('shape_selected', { shape_id: s.id, shape_category: categoryOfShape(s.id), source: 'picker' });
              }}
            >
              <svg viewBox={`0 0 ${ICON} ${ICON}`} aria-hidden="true">
                <path d={shapeIcon(s.id, ICON)} />
              </svg>
              <span>{shapeName(t, s)}</span>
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
                aria-label={t('common.deleteNamed', { name: shapeName(t, s) })}
                title={t('shape.deleteFromMine')}
                onClick={() => void onDeleteCustom(s)}
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M4 4l8 8M12 4l-8 8" />
                </svg>
              </button>
            </div>
          );
        })}
        {connected && (
          <a className="ai-tile" data-tour="ai" {...onLink('create')}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M6.5 1.5l1.3 3.7 3.7 1.3-3.7 1.3-1.3 3.7-1.3-3.7L1.5 6.5l3.7-1.3ZM12.5 9l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7Z" />
            </svg>
            <span>{t('shape.createWithAi')}</span>
          </a>
        )}
      </div>
      {activeCategory === 'custom' && deleteError && (
        <p className="hint warning" role="alert">
          {deleteError}
        </p>
      )}
      {shapeHint(t, def) && <p className="hint">{shapeHint(t, def)}</p>}
      {main.map(slider)}
      <MoreSettings changed={changedCount([base, true], ...(base ? [[thickness, LIMITS.thickness.default] as const] : []), ...rest.map((p) => [shape.params[p.key], p.default] as const))}>
        {rest.map(slider)}
        <Switch
          label={t('shape.base')}
          checked={base}
          onChange={(v) => {
            setBase(v);
            trackSetting('shape', 'base');
          }}
          hint={base ? undefined : t('shape.baseHint')}
        />
        {base && (
          <NumberField
            label={t('shape.thickness')}
            value={thickness}
            {...LIMITS.thickness}
            onChange={(v) => {
              setThickness(v);
              trackSetting('shape', 'thickness');
            }}
          />
        )}
      </MoreSettings>
    </Section>
  );
}

const MODES: TextMode[] = ['raised', 'inlay', 'engraved'];
const BACK_MODES: BackMode[] = ['inlay', 'engraved'];
const ALIGNS: TextAlign[] = ['left', 'center', 'right'];

const mm = (value: number) => formatNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const MAX_SHOWN = 8;

/** Picks a font, and offers one that has the characters the picked one lacks. */
function FontField({
  id,
  value,
  font,
  drawn,
  missing,
  tour,
  onChange,
}: {
  id: string;
  value: string;
  font: FontState;
  /** The text the font is for, as it is drawn. */
  drawn: string;
  missing: string[];
  tour?: string;
  onChange(id: string, reason?: 'missing_characters'): void;
}) {
  const { t } = useTranslation();
  // When the font lacks characters of the text, another font may have them: the search is run on request.
  const [searching, setSearching] = useState(false);
  /** The text for which no font was found, so the offer is not made again for it. */
  const [noFontFor, setNoFontFor] = useState<string | null>(null);
  const candidates = candidateFonts(missing, value);
  const onFindFont = async () => {
    setSearching(true);
    const found = await findCoveringFont(drawn, candidates, loadTypeface);
    setSearching(false);
    if (found) onChange(found, 'missing_characters');
    else setNoFontFor(drawn);
  };
  const shownMissing = missing.slice(0, MAX_SHOWN).join(' ') + (missing.length > MAX_SHOWN ? ' …' : '');

  return (
    <div className="field" data-tour={tour}>
      <label htmlFor={id}>{t('text.font')}</label>
      <FontPicker id={id} value={value} activeFont={font.font} text={drawn} onChange={(fontId) => onChange(fontId)} />
      {font.error && (
        <p className="hint warning" role="alert">
          {t('text.fontLoadFailed')}
        </p>
      )}
      {missing.length > 0 && (
        <div className="hint warning missing-glyphs" role="status">
          <p>{t('text.missingGlyphs', { count: missing.length, chars: shownMissing })}</p>
          {candidates.length > 0 && noFontFor !== drawn ? (
            <button type="button" className="ghost" disabled={searching} onClick={() => void onFindFont()}>
              {t('text.missingGlyphsFix')}
            </button>
          ) : (
            <p>{t('text.missingGlyphsNone')}</p>
          )}
        </div>
      )}
    </div>
  );
}

export function TextPanel({ preview }: { preview: Preview }) {
  const { t } = useTranslation();
  const text = useStore((s) => s.spec.text);
  const batch = useStore((s) => s.batch);
  // On a full circle or oval, text is always centred, so the control is hidden.
  const alignable = useStore((s) => getShape(s.spec.shape.id).wrap !== undefined || frameOf(s.spec).area?.round !== true);
  // A tag cut around its text has no spare room to pad or shift the text in.
  const wraps = useStore((s) => getShape(s.spec.shape.id).wrap !== undefined);
  const base = useStore((s) => s.spec.base);
  const { setText, setBatch } = useStore.getState();
  const info = preview.batch;

  return (
    <Section title={t('text.title')} step={2} collapseGroup="details" onUse={() => useView.getState().show('front')}>
      <Segmented
        label={t('text.make')}
        value={batch.enabled ? 'batch' : 'single'}
        options={[
          { value: 'single', label: t('text.oneTag') },
          { value: 'batch', label: t('text.batch') },
        ]}
        onChange={(v) => {
          const batchEnabled = v === 'batch';
          setBatch({ enabled: batchEnabled });
          track('batch_mode_changed', { batch_enabled: batchEnabled });
        }}
      />
      {batch.enabled ? (
        <div className="field" data-tour="text">
          <label htmlFor="batch-text">{t('text.batchLabel')}</label>
          <textarea
            id="batch-text"
            rows={4}
            value={batch.raw}
            placeholder={t('text.batchPlaceholder')}
            onChange={(e) => {
              setBatch({ raw: e.target.value });
              trackSetting('text', 'batch_list');
            }}
          />
          <p className="hint">
            {t('text.batchHint', { limit: BATCH_LIMIT })} {wraps ? t('text.batchEachCut') : t('text.batchSameSize')}
          </p>
          {info && info.entries.length > 0 && (
            <p className="hint strong" role="status">
              {info.truncated
                ? t('text.batchCountTruncated', { count: info.entries.length, limit: BATCH_LIMIT })
                : t('text.batchCount', { count: info.entries.length })}
              {info.tightest && preview.model.textSize && !wraps
                ? ` ${t('text.batchFitted', { size: mm(preview.model.textSize), text: info.tightest })}`
                : ''}
            </p>
          )}
        </div>
      ) : (
        <div className="field" data-tour="text">
          <label htmlFor="label-text">{t('text.label')}</label>
          <input
            id="label-text"
            type="text"
            value={text.content}
            maxLength={MAX_TEXT_LENGTH}
            placeholder={t('text.samplePlaceholder')}
            onChange={(e) => {
              setText({ content: e.target.value });
              trackSetting('text', 'content');
            }}
          />
        </div>
      )}
      <p className="hint" data-tour="text">
        <Trans i18nKey="text.lineSyntax" components={{ code: <code /> }} />
      </p>

      <FontField
        id="font"
        tour="text"
        value={text.font}
        font={preview.font}
        drawn={preview.drawn}
        missing={preview.missing}
        onChange={(fontId, reason) => {
          setText({ font: fontId });
          track('font_selected', { font_id: fontId, side: 'front', reason });
        }}
      />

      <NumberField
        label={t('text.size')}
        value={text.size}
        {...LIMITS.textSize}
        onChange={(v) => {
          setText({ size: v });
          trackSetting('text', 'size');
        }}
        hint={
          preview.model.textShrunk && preview.model.textSize
            ? t('text.shrunk', { size: mm(preview.model.textSize) })
            : undefined
        }
      />
      {/* Without a plate there is nothing to cut the text into: it is what stands on the bed. */}
      {base && (
        <Segmented
          label={t('text.style')}
          value={text.mode}
          options={MODES.map((mode) => ({ value: mode, label: t(`text.modes.${mode}`) }))}
          onChange={(v) => {
            setText({ mode: v });
            track('text_style_selected', { text_style: v });
          }}
          hint={t(`text.modeHints.${text.mode}`)}
        />
      )}
      <MoreSettings
        changed={changedCount(
          [text.height, LIMITS.textHeight.default],
          ...(alignable ? [[text.align, 'center'] as const] : []),
          ...(wraps ? [] : [[text.padding, LIMITS.padding.default] as const, [text.offsetY, LIMITS.offsetY.default] as const]),
        )}
      >
        <NumberField
          label={t(`text.heightLabels.${base ? text.mode : 'bare'}`)}
          value={text.height}
          {...LIMITS.textHeight}
          onChange={(v) => {
            setText({ height: v });
            trackSetting('text', 'height');
          }}
        />
        {alignable && (
          <Segmented
            label={t('text.align')}
            value={text.align}
            options={ALIGNS.map((align) => ({ value: align, label: t(`text.aligns.${align}`) }))}
            onChange={(v) => {
              setText({ align: v });
              trackSetting('text', 'align');
            }}
          />
        )}
        {!wraps && (
          <>
            <NumberField
              label={t('text.padding')}
              value={text.padding}
              {...LIMITS.padding}
              onChange={(v) => {
                setText({ padding: v });
                trackSetting('text', 'padding');
              }}
            />
            <NumberField
              label={t('text.offset')}
              value={text.offsetY}
              {...LIMITS.offsetY}
              onChange={(v) => {
                setText({ offsetY: v });
                trackSetting('text', 'offset');
              }}
            />
          </>
        )}
      </MoreSettings>
    </Section>
  );
}

/** The underside of the plate. The QR code comes first here because it goes above the text there. */
export function BackPanel({ preview }: { preview: Preview }) {
  const { t } = useTranslation();
  const { text, qr, mode, depth, offsetY } = useStore((s) => s.spec.back);
  const base = useStore((s) => s.spec.base);
  const { setBack, setBackText, setBackQr } = useStore.getState();
  const made = preview.model.back;

  if (!base) {
    return (
      <Section title={t('back.title')} step={3} collapseGroup="details" tour="back">
        <p className="hint">{t('back.noBase')}</p>
      </Section>
    );
  }
  return (
    <Section title={t('back.title')} step={3} collapseGroup="details" tour="back" onUse={() => useView.getState().show('back')}>
      <Switch
        label={t('back.qr')}
        checked={qr.enabled}
        onChange={(v) => {
          setBackQr({ enabled: v });
          track('back_qr_toggled', { enabled: v });
        }}
      />
      {qr.enabled && (
        <div className="sub-controls">
          <div className="field">
            <label htmlFor="qr-content">{t('back.qrContent')}</label>
            <input
              id="qr-content"
              type="text"
              value={qr.content}
              maxLength={MAX_QR_LENGTH}
              placeholder="https://"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) => {
                setBackQr({ content: e.target.value });
                trackSetting('back', 'qr_content');
              }}
            />
            <p className="hint">{t('back.qrHint')}</p>
          </div>
          {/* What became of the size asked for is said whether or not the size is in sight. */}
          {made.qrSize !== null && Math.abs(made.qrSize - qr.size) >= 0.05 && <p className="hint">{t('back.qrResized', { size: mm(made.qrSize) })}</p>}
        </div>
      )}

      <Switch
        label={t('back.text')}
        checked={text.enabled}
        onChange={(v) => {
          setBackText({ enabled: v });
          track('back_text_toggled', { enabled: v });
        }}
      />
      {text.enabled && (
        <div className="sub-controls">
          <div className="field">
            <label htmlFor="back-text">{t('back.label')}</label>
            <input
              id="back-text"
              type="text"
              value={text.content}
              maxLength={MAX_TEXT_LENGTH}
              placeholder={t('text.samplePlaceholder')}
              onChange={(e) => {
                setBackText({ content: e.target.value });
                trackSetting('back', 'content');
              }}
            />
          </div>
          <p className="hint">
            <Trans i18nKey="text.lineSyntax" components={{ code: <code /> }} />
          </p>
          <FontField
            id="back-font"
            value={text.font}
            {...preview.back}
            onChange={(fontId, reason) => {
              setBackText({ font: fontId });
              track('font_selected', { font_id: fontId, side: 'back', reason });
            }}
          />
          {made.textShrunk && made.textSize && <p className="hint">{t('text.shrunk', { size: mm(made.textSize) })}</p>}
        </div>
      )}

      {(qr.enabled || text.enabled) && (
        <MoreSettings
          changed={changedCount(
            ...(qr.enabled ? [[qr.size, LIMITS.qrSize.default] as const] : []),
            ...(text.enabled ? [[text.size, LIMITS.backTextSize.default] as const, [text.align, 'center'] as const, [text.padding, LIMITS.backPadding.default] as const] : []),
            [mode, 'inlay'],
            [depth, LIMITS.backDepth.default],
            [offsetY, LIMITS.offsetY.default],
          )}
        >
          {qr.enabled && (
            <NumberField
              label={t('back.qrSize')}
              value={qr.size}
              {...LIMITS.qrSize}
              onChange={(v) => {
                setBackQr({ size: v });
                trackSetting('back', 'qr_size');
              }}
            />
          )}
          {text.enabled && (
            <>
              <NumberField
                label={t('text.size')}
                value={text.size}
                {...LIMITS.backTextSize}
                onChange={(v) => {
                  setBackText({ size: v });
                  trackSetting('back', 'size');
                }}
              />
              <Segmented
                label={t('text.align')}
                value={text.align}
                options={ALIGNS.map((align) => ({ value: align, label: t(`text.aligns.${align}`) }))}
                onChange={(v) => {
                  setBackText({ align: v });
                  trackSetting('back', 'align');
                }}
              />
              <NumberField
                label={t('text.padding')}
                value={text.padding}
                {...LIMITS.backPadding}
                onChange={(v) => {
                  setBackText({ padding: v });
                  trackSetting('back', 'padding');
                }}
              />
            </>
          )}
          <Segmented
            label={t('text.style')}
            value={mode}
            options={BACK_MODES.map((m) => ({ value: m, label: t(`text.modes.${m}`) }))}
            onChange={(v) => {
              setBack({ mode: v });
              trackSetting('back', 'style');
            }}
            hint={t(`back.modeHints.${mode}`)}
          />
          <NumberField
            label={t(`text.heightLabels.${mode}`)}
            value={depth}
            {...LIMITS.backDepth}
            onChange={(v) => {
              setBack({ depth: v });
              trackSetting('back', 'depth');
            }}
          />
          <NumberField
            label={t('text.offset')}
            value={offsetY}
            {...LIMITS.offsetY}
            onChange={(v) => {
              setBack({ offsetY: v });
              trackSetting('back', 'offset');
            }}
          />
        </MoreSettings>
      )}
    </Section>
  );
}

const ANCHOR_ORDER: HoleAnchor[] = ['left', 'right', 'top', 'bottom'];

export function ExtrasPanel() {
  const { t } = useTranslation();
  const shapeId = useStore((s) => s.spec.shape.id);
  const hole = useStore((s) => s.spec.hole);
  const border = useStore((s) => s.spec.border);
  const mirror = useStore((s) => s.spec.mirror);
  const base = useStore((s) => s.spec.base);
  const { setHole, setBorder, setMirror } = useStore.getState();
  const def = getShape(shapeId);
  const canHole = base && def.holeAnchors.length > 0;
  const canBorder = def.border !== false;
  const holeOptions = ANCHOR_ORDER.filter((a) => def.holeAnchors.includes(a)).map((a) => ({ value: a, label: t(`extras.anchors.${a}`) }));

  return (
    <Section title={t('extras.title')} step={4} collapseGroup="details" tour="extras">
      <Switch
        label={t('extras.hole')}
        checked={hole.enabled && canHole}
        disabled={!canHole}
        onChange={(v) => {
          setHole({ enabled: v });
          track('mounting_hole_toggled', { enabled: v });
        }}
        hint={canHole ? undefined : t(base ? 'extras.noHoleRoom' : 'extras.holeNoBase')}
      />
      <Switch
        label={t('extras.border')}
        checked={border.enabled && canBorder}
        disabled={!canBorder}
        onChange={(v) => {
          setBorder({ enabled: v });
          track('raised_border_toggled', { enabled: v });
        }}
        hint={canBorder ? undefined : t('extras.noBorderRoom')}
      />
      <MoreSettings
        changed={changedCount(
          ...(hole.enabled && canHole
            ? [[hole.diameter, LIMITS.holeDiameter.default] as const, [hole.style, def.defaultHole?.style ?? 'inside'] as const, [hole.anchor, def.holeAnchors[0]] as const]
            : []),
          ...(border.enabled && canBorder
            ? [[border.width, LIMITS.borderWidth.default] as const, [border.height, LIMITS.borderHeight.default] as const, [border.matchTextColour, false] as const]
            : []),
          [mirror, false],
        )}
      >
        {hole.enabled && canHole && (
          <>
            {!def.wrap && (
              <Segmented
                label={t('extras.holeStyle')}
                value={hole.style}
                options={[
                  { value: 'inside', label: t('extras.holeInside') },
                  { value: 'loop', label: t('extras.holeLoop') },
                ]}
                onChange={(v) => {
                  setHole({ style: v });
                  trackSetting('extras', 'hole_style');
                }}
              />
            )}
            <NumberField
              label={t('extras.holeDiameter')}
              value={hole.diameter}
              {...LIMITS.holeDiameter}
              onChange={(v) => {
                setHole({ diameter: v });
                trackSetting('extras', 'hole_diameter');
              }}
            />
            {holeOptions.length > 1 && (
              <Segmented
                label={t('extras.holePosition')}
                value={hole.anchor}
                options={holeOptions}
                onChange={(v) => {
                  setHole({ anchor: v });
                  trackSetting('extras', 'hole_position');
                }}
              />
            )}
          </>
        )}
        {border.enabled && canBorder && (
          <>
            <NumberField
              label={t('extras.borderWidth')}
              value={border.width}
              {...LIMITS.borderWidth}
              onChange={(v) => {
                setBorder({ width: v });
                trackSetting('extras', 'border_width');
              }}
            />
            <NumberField
              label={t('extras.borderHeight')}
              value={border.height}
              {...LIMITS.borderHeight}
              onChange={(v) => {
                setBorder({ height: v });
                trackSetting('extras', 'border_height');
              }}
            />
            <Switch
              label={t('extras.matchTextColour')}
              checked={border.matchTextColour}
              onChange={(v) => {
                setBorder({ matchTextColour: v });
                trackSetting('extras', 'border_colour');
              }}
            />
          </>
        )}
        <Switch
          label={t('extras.mirror')}
          checked={mirror}
          onChange={(v) => {
            setMirror(v);
            track('stamp_mirror_toggled', { enabled: v });
          }}
          hint={t('extras.mirrorHint')}
        />
      </MoreSettings>
    </Section>
  );
}
