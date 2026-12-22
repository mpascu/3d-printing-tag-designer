import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FONT_STYLES, FONTS } from '../fonts/catalog';
import { fontPreview, type FontPreview } from '../fonts/preview';
import type { Typeface } from '../fonts/typeface';
import { fontGroupLabel } from '../i18n/text';

interface FontPickerProps {
  id: string;
  value: string;
  /** Currently loaded typeface for `value`, so the trigger renders in its own font immediately. */
  activeFont: Typeface | null;
  /** The text the font is for. Fonts that cannot draw its script are shown dimmed. */
  text?: string;
  onChange(id: string): void;
}

let previewCache: Record<string, FontPreview> | null = null;
let previewPromise: Promise<Record<string, FontPreview>> | null = null;

function loadFontPreviews(): Promise<Record<string, FontPreview>> {
  if (previewCache) return Promise.resolve(previewCache);
  if (!previewPromise) {
    previewPromise = import('virtual:font-previews').then((m) => {
      previewCache = m.default;
      return m.default;
    });
  }
  return previewPromise;
}

function Specimen({ preview, name }: { preview: FontPreview | undefined; name: string }) {
  if (!preview || !preview.d) return <span className="font-specimen-fallback">{name}</span>;
  const heightPx = Math.min(24, Math.max(12, Math.round(preview.emH * 15)));
  const widthPx = Math.round(preview.emW * 15);
  return (
    <span className="font-specimen">
      <svg
        className="font-preview-svg"
        viewBox={preview.vb}
        style={{ height: `${heightPx}px`, width: `${widthPx}px` }}
        preserveAspectRatio="xMinYMid meet"
        aria-hidden="true"
      >
        <path d={preview.d} />
      </svg>
      <span className="sr-only">{name}</span>
    </span>
  );
}

/**
 * Custom font picker where every option is rendered in its own typeface using
 * pre-built SVG outlines of the bundled fonts (zero external font requests).
 */
export function FontPicker({ id, value, activeFont, text = '', onChange }: FontPickerProps) {
  const { t } = useTranslation();
  const needsCyrillic = /[\u0400-\u04FF]/.test(text);
  const [open, setOpen] = useState(false);
  const [previews, setPreviews] = useState<Record<string, FontPreview> | null>(() => previewCache);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const selected = useMemo(() => FONTS.find((f) => f.id === value) ?? FONTS[0], [value]);

  // Render the selected font on the trigger immediately from the already-loaded typeface.
  const triggerPreview = useMemo(() => {
    if (previews?.[selected.id]) return previews[selected.id];
    if (activeFont) return fontPreview(activeFont, selected.name);
    return undefined;
  }, [previews, selected, activeFont]);

  const ensurePreviews = () => {
    if (previews) return;
    void loadFontPreviews().then(setPreviews);
  };

  useEffect(() => {
    if (!open) return;
    ensurePreviews();
    // Scroll the currently selected option into view inside the dropdown.
    const activeEl = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    activeEl?.scrollIntoView({ block: 'nearest' });

    const onMouseDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const idx = FONTS.findIndex((f) => f.id === value);
        const next = FONTS[(idx + (e.key === 'ArrowDown' ? 1 : FONTS.length - 1)) % FONTS.length];
        onChange(next.id);
      } else if (e.key === 'Enter') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, value, onChange]);

  return (
    <div className="font-picker" ref={wrapRef}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className="font-picker-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('text.fontLabel', { name: selected.name })}
        onMouseEnter={ensurePreviews}
        onFocus={ensurePreviews}
        onClick={() => setOpen((prev) => !prev)}
      >
        <Specimen preview={triggerPreview} name={selected.name} />
        <svg className="font-picker-chevron" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>

      {open && (
        <div ref={listRef} className="font-picker-menu" role="listbox" aria-label={t('text.font')}>
          {FONT_STYLES.map(({ style }) => {
            const label = fontGroupLabel(t, style);
            const items = FONTS.filter((f) => f.style === style);
            return (
              <div key={style} className="font-picker-group" role="group" aria-label={label}>
                <div className="font-picker-group-label" aria-hidden="true">
                  {label}
                </div>
                {items.map((f) => {
                  const isSelected = f.id === value;
                  const unsupported = needsCyrillic && !f.cyrillic;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`font-picker-option${isSelected ? ' active' : ''}${unsupported ? ' unsupported' : ''}`}
                      title={unsupported ? t('fonts.noCyrillic') : f.name}
                      onClick={() => {
                        onChange(f.id);
                        setOpen(false);
                        triggerRef.current?.focus();
                      }}
                    >
                      <Specimen preview={previews?.[f.id]} name={f.name} />
                      {isSelected && (
                        <svg className="font-picker-check" viewBox="0 0 16 16" aria-hidden="true">
                          <path d="M3.5 8.5l3 3 6-6.5" />
                        </svg>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
