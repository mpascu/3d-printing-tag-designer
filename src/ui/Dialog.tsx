import { useEffect, useRef, type ReactNode } from 'react';

const FOCUSABLE = 'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';

interface DialogProps {
  /** The id of the heading that names the dialog. */
  labelledBy: string;
  /** Extra classes for the dialog's frame, such as `modal-compact`. */
  className?: string;
  /** The step of the tour that shows this dialog. While it does, the dialog is there to look at and leaves the keyboard to the tour. */
  tour?: string;
  /** Called when the backdrop is clicked. Left out, a click outside does nothing. */
  onDismiss?(): void;
  children: ReactNode;
}

/**
 * The frame every pop-up dialog shares: a backdrop over the page and the box
 * on it. It keeps the keyboard inside while it is open: focus moves into the
 * dialog, Tab goes round its own controls, and focus returns to where it was
 * when the dialog closes. Escape is left to whoever opened it.
 */
export function Dialog({ labelledBy, className, tour, onDismiss, children }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || tour) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // A field that asked for the focus itself keeps it.
    if (!dialog.contains(document.activeElement)) dialog.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      // With one dialog over another, only the one on top answers.
      const open = document.querySelectorAll('.modal');
      if (open[open.length - 1] !== dialog) return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
      if (items.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!dialog.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && (active === first || active === dialog)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (opener?.isConnected) opener.focus();
    };
  }, [tour]);

  return (
    <div
      className={tour ? 'modal-backdrop guided' : 'modal-backdrop'}
      role="presentation"
      inert={tour !== undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget) onDismiss?.();
      }}
    >
      <div ref={ref} className={className ? `modal ${className}` : 'modal'} role="dialog" aria-modal={!tour} aria-labelledby={labelledBy} data-tour={tour} tabIndex={-1}>
        {children}
      </div>
    </div>
  );
}
