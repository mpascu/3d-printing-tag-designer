import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatInputNumber, parseDecimal } from '../i18n/format';
import { unitLabel } from '../i18n/text';

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  hint?: string;
  onChange(value: number): void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A slider for coarse changes paired with a box for typing an exact value. */
export function NumberField({ label, value, min, max, step, unit = 'mm', hint, onChange }: NumberFieldProps) {
  const { t } = useTranslation();
  const id = useId();
  const shownUnit = unitLabel(t, unit);
  const [draft, setDraft] = useState<string | null>(null);
  // If the value changes elsewhere (reset, shape switch), drop any half-typed text.
  useEffect(() => setDraft(null), [value]);

  const commit = () => {
    if (draft === null) return;
    const parsed = parseDecimal(draft);
    if (parsed !== null) onChange(clamp(parsed, min, max));
    setDraft(null);
  };

  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor={id}>{label}</label>
        <span className="field-value">
          <input
            className="number"
            inputMode="decimal"
            aria-label={shownUnit ? t('field.valueIn', { label, unit: shownUnit }) : label}
            value={draft ?? formatInputNumber(value)}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') setDraft(null);
            }}
          />
          {shownUnit && <span className="unit">{shownUnit}</span>}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        // Lets the stylesheet colour the part of the track left of the thumb.
        style={{ '--fill': `${((clamp(value, min, max) - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange(value: T): void;
  hint?: string;
  disabled?: boolean;
  /** Only the choice itself, where what it is about is plain to see. */
  bare?: boolean;
}

export function Segmented<T extends string>({ label, value, options, onChange, hint, disabled, bare }: SegmentedProps<T>) {
  const choice = (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          className={option.value === value ? 'active' : ''}
          disabled={disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
  if (bare) return choice;
  return (
    <div className="field">
      <div className="field-head">
        <span className="field-label">{label}</span>
      </div>
      {choice}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

interface SwitchProps {
  label: string;
  checked: boolean;
  onChange(checked: boolean): void;
  hint?: string;
  disabled?: boolean;
}

export function Switch({ label, checked, onChange, hint, disabled }: SwitchProps) {
  return (
    <div className="field">
      <label className={`switch${disabled ? ' disabled' : ''}`}>
        <span>{label}</span>
        <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className="track" aria-hidden="true" />
      </label>
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

/** Choices shown as bubbles, any number of which can be on, up to `max`. */
export function Bubbles<T extends string>({ label, options, picked, max, onChange, disabled }: { label: string; options: readonly { value: T; label: string }[]; picked: readonly T[]; max?: number; onChange(next: T[]): void; disabled?: boolean }) {
  const full = max !== undefined && picked.length >= max;
  return (
    <div className="bubbles" role="group" aria-label={label}>
      {options.map(({ value, label: words }) => {
        const on = picked.includes(value);
        return (
          <button key={value} type="button" className={on ? 'bubble on' : 'bubble'} aria-pressed={on} disabled={disabled || (full && !on)} onClick={() => onChange(on ? picked.filter((v) => v !== value) : [...picked, value])}>
            {words}
          </button>
        );
      })}
    </div>
  );
}

/** Whether each value differs from its usual one, counted: what `MoreSettings` says of the settings it holds. */
export const changedCount = (...pairs: (readonly [value: unknown, usual: unknown])[]): number => pairs.filter(([value, usual]) => value !== usual).length;

/**
 * The settings of a section that most people never need. They are one click
 * away, and while they are out of sight it says how many of them are not at
 * their usual value, so that nothing about a tag is a surprise.
 */
export function MoreSettings({ changed, children }: { changed: number; children: ReactNode }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={open ? 'more open' : 'more'}>
      <button type="button" className="more-toggle" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((was) => !was)}>
        <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 6l4 4 4-4" />
        </svg>
        <span>{open ? t('common.fewer') : t('common.more')}</span>
        {changed > 0 && <span className="more-mark">{t('common.changed', { count: changed })}</span>}
      </button>
      {open && (
        <div id={id} className="more-body">
          {children}
        </div>
      )}
    </div>
  );
}

/** Told to open (every section) or to close (the sections of one group). */
const sectionListeners = new Set<(open: boolean, group?: string) => void>();

/** Closes every open section that belongs to `group`. The user can open them again as usual. */
export function collapseSections(group: string): void {
  sectionListeners.forEach((listener) => listener(false, group));
}

/** Opens every section, whatever its group. The user can close them again as usual. */
export function openSections(): void {
  sectionListeners.forEach((listener) => listener(true));
}

export function Section({
  title,
  step,
  defaultOpen = true,
  collapseGroup,
  tour,
  onUse,
  children,
}: {
  title: string;
  step?: number;
  defaultOpen?: boolean;
  /** Sections sharing a group can be closed together with `collapseSections`. */
  collapseGroup?: string;
  /** The step of the tour that points at this section (see `Tour.tsx`). */
  tour?: string;
  /** Called when anything in the section is clicked, takes the focus or is changed. */
  onUse?(): void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    const listener = (wanted: boolean, group?: string) => {
      if (wanted) setOpen(true);
      else if (collapseGroup && group === collapseGroup) setOpen(false);
    };
    sectionListeners.add(listener);
    return () => {
      sectionListeners.delete(listener);
    };
  }, [collapseGroup]);
  return (
    <section className={`panel${open ? '' : ' collapsed'}`} data-tour={tour}>
      <h2>
        <button type="button" className="panel-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span className="panel-title">
            {step !== undefined && (
              <span className="panel-step" aria-hidden="true">
                {step}
              </span>
            )}
            <span>{title}</span>
          </span>
          <svg className="panel-chevron" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 6l4 4 4-4" />
          </svg>
        </button>
      </h2>
      {open && (
        <div className="panel-body" onClick={onUse} onFocus={onUse} onInput={onUse}>
          {children}
        </div>
      )}
    </section>
  );
}
