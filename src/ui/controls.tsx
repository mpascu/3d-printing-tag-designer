import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';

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
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  // If the value changes elsewhere (reset, shape switch), drop any half-typed text.
  useEffect(() => setDraft(null), [value]);

  const commit = () => {
    if (draft === null) return;
    const parsed = Number(draft.replace(',', '.'));
    if (draft.trim() !== '' && Number.isFinite(parsed)) onChange(clamp(parsed, min, max));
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
            aria-label={`${label}${unit ? ` in ${unit}` : ''}`}
            value={draft ?? String(value)}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') setDraft(null);
            }}
          />
          {unit && <span className="unit">{unit}</span>}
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
}

export function Segmented<T extends string>({ label, value, options, onChange, hint, disabled }: SegmentedProps<T>) {
  return (
    <div className="field">
      <div className="field-head">
        <span className="field-label">{label}</span>
      </div>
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

const collapseListeners = new Set<(group: string) => void>();

/** Closes every open section that belongs to `group`. The user can open them again as usual. */
export function collapseSections(group: string): void {
  collapseListeners.forEach((listener) => listener(group));
}

export function Section({
  title,
  step,
  defaultOpen = true,
  collapseGroup,
  children,
}: {
  title: string;
  step?: number;
  defaultOpen?: boolean;
  /** Sections sharing a group can be closed together with `collapseSections`. */
  collapseGroup?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (!collapseGroup) return;
    const listener = (group: string) => {
      if (group === collapseGroup) setOpen(false);
    };
    collapseListeners.add(listener);
    return () => {
      collapseListeners.delete(listener);
    };
  }, [collapseGroup]);
  return (
    <section className={`panel${open ? '' : ' collapsed'}`}>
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
      {open && <div className="panel-body">{children}</div>}
    </section>
  );
}
