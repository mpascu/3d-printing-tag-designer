import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { secondsSince, track } from '../analytics';
import { brand } from '../brand';
import { tourSeconds, tourSteps, useDesktop, useTour, type TourStepId } from '../state/tour';
import { useStore } from '../state/store';
import { useView } from '../state/view';
import { openSections } from './controls';
import { centreCard, clip, inflate, placeCard, union, type Box, type Side, type Size } from './tourLayout';

/** How one step lights its part of the page. The part itself is whatever carries `data-tour="<step>"`. */
interface StepView {
  /** The side of the lit part the card goes on, when it fits there. */
  side: Side;
  /** How far the light reaches past the part, in pixels. Negative keeps it inside the part's edges. */
  pad: number;
  /** The lit part can be used while the step is shown. Everywhere else the page is out of reach. */
  live?: boolean;
  /** A second part that is lit too, without the frame around it: its `data-tour` and how far the light reaches past it. */
  also?: { part: string; pad: number };
}

const VIEWS: Record<TourStepId, StepView> = {
  shape: { side: 'right', pad: -6 },
  text: { side: 'right', pad: 10 },
  back: { side: 'right', pad: -6, also: { part: 'viewer', pad: -6 } },
  extras: { side: 'right', pad: -6 },
  colours: { side: 'bottom', pad: 7 },
  library: { side: 'left', pad: 0, also: { part: 'saving', pad: 7 } },
  ai: { side: 'bottom', pad: 5 },
  viewer: { side: 'left', pad: -6, live: true },
};

/** The light never touches the edge of the window. */
const EDGE = 4;
/**
 * Frames to wait for a part that is not on the page, such as the saving
 * buttons while their code is on its way, before its step is left out.
 */
const PATIENCE = 45;

const boxOf = (el: Element): Box => {
  const { left, top, width, height } = el.getBoundingClientRect();
  return { left, top, width, height };
};

/** The nearest thing an element scrolls inside, which on a desktop is the settings column. */
function scrollerOf(el: Element): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

const partsOf = (part: string) =>
  [...document.querySelectorAll<HTMLElement>(`[data-tour~="${part}"]`)].filter((el) => el.getClientRects().length > 0);

/** The light on a part, as it shows on screen right now: whatever has scrolled out of sight is left out. */
function litBox(part: string, pad: number): Box | null {
  const shown = partsOf(part).flatMap((el) => {
    const scroller = scrollerOf(el);
    const box = scroller ? clip(boxOf(el), boxOf(scroller)) : boxOf(el);
    return box ? [box] : [];
  });
  const all = union(shown);
  return all && clip(inflate(all, pad), inflate({ left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }, -EDGE));
}

/**
 * Scrolls the settings so that a step's part is in sight: in the middle when
 * it fits, from its top when it does not. Where each scroller stood before the
 * tour first moved it goes into `moved`, to be put back when the tour ends.
 */
function bringIntoView(step: TourStepId, moved: Map<HTMLElement, number>): void {
  const parts = partsOf(step);
  const scroller = parts.length > 0 ? scrollerOf(parts[0]) : null;
  const all = union(parts.map(boxOf));
  if (!scroller || !all) return;
  if (!moved.has(scroller)) moved.set(scroller, scroller.scrollTop);
  const frame = boxOf(scroller);
  scroller.scrollTop += all.top - frame.top - Math.max(0, (frame.height - all.height) / 2);
}

/**
 * The tour: a welcome over the whole app, then one step per part of it. Each
 * step puts the rest of the page in shadow and a card beside the part that is
 * left lit. The page under it is the real one, not a copy, so what the tour
 * shows is what the visitor has when it ends.
 */
export default function Tour() {
  const { t } = useTranslation();
  const close = useTour((s) => s.close);
  const trigger = useTour((s) => s.trigger);
  const desktop = useDesktop();
  const [steps, setSteps] = useState(() => tourSteps());
  /** The step being shown, counted from 0. Before the first one, at -1, is the welcome. */
  const [at, setAt] = useState(-1);
  const [viewport, setViewport] = useState<Size>(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const [lit, setLit] = useState<Box | null>(null);
  /** The second lit part. It stays where it last was while its light fades. */
  const [opening, setOpening] = useState<Box | null>(null);
  const [cardSize, setCardSize] = useState<Size | null>(null);
  /** The card is where it belongs and has been drawn there, so from now on it may glide. */
  const [settled, setSettled] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const moved = useRef(new Map<HTMLElement, number>());
  const [openedAt] = useState(() => Date.now());
  const step: TourStepId | null = at >= 0 ? (steps[at] ?? null) : null;
  const last = at === steps.length - 1;
  const placed = cardSize !== null;

  const position = { step: step ?? ('welcome' as const), step_number: at + 1, steps: steps.length, trigger };
  const skip = (method: 'button' | 'escape' | 'window_narrowed') => {
    track('tour_skipped', { ...position, method, seconds: secondsSince(openedAt) });
    close();
  };
  const next = () => {
    if (!last) return setAt(at + 1);
    track('tour_completed', { steps: steps.length, trigger, seconds: secondsSince(openedAt) });
    close();
  };
  const back = () => setAt(Math.max(0, at - 1));

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const scrolled = moved.current;
    // A section that was folded away has nothing to point at.
    openSections();
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      scrolled.forEach((top, scroller) => {
        scroller.scrollTop = top;
      });
      scrolled.clear();
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  // The tour is not for a narrow window: one dragged narrow while it is open loses it.
  useEffect(() => {
    if (!desktop) skip('window_narrowed');
  }, [desktop]);

  // A step whose part never turned up is left out, which can leave the count short of where the tour was.
  useEffect(() => {
    if (steps.length === 0) close();
    else if (at >= steps.length) setAt(steps.length - 1);
  }, [at, steps.length, close]);

  // Follows the lit part for as long as its step is shown: the page under the tour is live, and can move.
  useEffect(() => {
    if (!step) {
      setLit(null);
      return;
    }
    bringIntoView(step, moved.current);
    let frame = 0;
    let missed = 0;
    let seen = false;
    let was = '';
    const look = () => {
      const box = litBox(step, VIEWS[step].pad);
      if (box) {
        missed = 0;
        // Reported once it is lit, so a step that is left out does not count as seen.
        if (!seen) track('tour_step_viewed', position);
        seen = true;
        const also = VIEWS[step].also;
        const second = also ? litBox(also.part, also.pad) : null;
        const now = [box, second].map((b) => b && [b.left, b.top, b.width, b.height].map(Math.round).join()).join('|');
        if (now !== was) {
          was = now;
          setLit(box);
          if (second) setOpening(second);
        }
      } else if (++missed > PATIENCE) {
        setSteps((list) => list.filter((id) => id !== step));
        return;
      }
      frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [step]);

  // Saved designs open their gallery for as long as their step is shown (see `CloudControls`).
  useEffect(() => {
    const { setStep } = useTour.getState();
    setStep(step);
    return () => setStep(null);
  }, [step]);

  // The back of the tag is out of sight, so its step turns the tag over, and turns it back when it is done.
  useEffect(() => {
    const { text, qr } = useStore.getState().spec.back;
    if (step !== 'back' || !(text.enabled || qr.enabled)) return;
    const { side, show } = useView.getState();
    show('back');
    return () => show(side);
  }, [step]);

  // The card's size depends on its words, so it is measured, and measured again whenever it changes.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const measure = () =>
      setCardSize((was) => (was && was.width === card.offsetWidth && was.height === card.offsetHeight ? was : { width: card.offsetWidth, height: card.offsetHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!placed) return;
    const frame = requestAnimationFrame(() => setSettled(true));
    return () => cancelAnimationFrame(frame);
  }, [placed]);

  // The way forward takes the focus at every step, so Enter alone goes through the tour.
  useEffect(() => {
    if (placed) primaryRef.current?.focus({ preventScroll: true });
  }, [at, placed]);

  // Set again at every draw, so the keys always act on the step now showing.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const card = cardRef.current;
      if (!card) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        skip('escape');
        return;
      }
      const active = document.activeElement;
      const inside = card.contains(active);
      // The arrows move between steps but never end the tour: that takes the button, or Escape.
      if (e.key === 'ArrowRight' && inside && !last) return next();
      if (e.key === 'ArrowLeft' && inside && at > 0) return back();
      if (e.key !== 'Tab') return;
      // The keyboard stays in the card, as it does in a dialog.
      const items = [...card.querySelectorAll<HTMLElement>('button:not(:disabled)')];
      if (items.length === 0) return;
      const first = items[0];
      const end = items[items.length - 1];
      if (!inside) {
        e.preventDefault();
        (e.shiftKey ? end : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        end.focus();
      } else if (!e.shiftKey && active === end) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  const view = step ? VIEWS[step] : null;
  const target = view && lit;
  // On the welcome the light is the whole window, so the shadow of the first step closes in from the edges.
  const spot: Box = target ?? { left: 0, top: 0, ...viewport };
  const shadeStyle: CSSProperties = opening
    ? { maskPosition: `${opening.left}px ${opening.top}px, 0 0`, maskSize: `${opening.width}px ${opening.height}px, 100% 100%` }
    : { maskImage: 'none' };
  const place = cardSize && (target ? placeCard(target, cardSize, viewport, view.side) : centreCard(cardSize, viewport));
  const cardStyle: CSSProperties = place ? { transform: `translate3d(${Math.round(place.left)}px, ${Math.round(place.top)}px, 0)` } : {};
  // A part that can be used is cut out of the sheet that keeps the pointer off the page.
  const veilStyle: CSSProperties =
    target && view.live
      ? {
          clipPath: `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${spot.left}px ${spot.top}px, ${spot.left + spot.width}px ${spot.top}px, ${spot.left + spot.width}px ${spot.top + spot.height}px, ${spot.left}px ${spot.top + spot.height}px, ${spot.left}px ${spot.top}px)`,
        }
      : {};

  return (
    <div className="tour" data-phase={step ? 'step' : 'welcome'}>
      <div className="tour-veil" style={veilStyle} onMouseDown={(e) => e.preventDefault()} />
      <div className={`tour-shade${view?.also ? ' open' : ''}`} style={shadeStyle}>
        <div className="tour-spot" style={{ left: spot.left, top: spot.top, width: spot.width, height: spot.height }} />
      </div>
      <div
        ref={cardRef}
        className={['tour-card', placed ? 'placed' : '', settled ? 'settled' : ''].filter(Boolean).join(' ')}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        style={cardStyle}
      >
        <div className="tour-box" data-side={place?.side ?? undefined} style={{ '--arrow': `${place?.arrow ?? 0}px` } as CSSProperties}>
          {place?.side && <span className="tour-arrow" aria-hidden="true" />}
          {step && (
            <div className="tour-progress">
              <div className="tour-segments" aria-hidden="true">
                {steps.map((id, i) => (
                  <span key={id} className={i <= at ? 'done' : ''} />
                ))}
              </div>
              <p className="tour-count">{t('tour.progress', { current: at + 1, total: steps.length })}</p>
            </div>
          )}
          {/* Read out as the words change. The words inside are drawn afresh at each step, which is what fades them in. */}
          <div className="tour-copy" aria-live="polite">
            {step ? (
              <div className="tour-text" key={step}>
                <h2 id="tour-title">{t(`tour.steps.${step}.title`)}</h2>
                <p id="tour-body">
                  {t(`tour.steps.${step}.body`, { save: t('designs.save'), mine: t('designs.mine'), tab: t('shape.categories.ai'), reset: t('viewer.reset') })}
                </p>
              </div>
            ) : (
              <div className="tour-text">
                <h2 id="tour-title">{t('tour.welcome.title', { name: brand.name })}</h2>
                <p id="tour-body">{t('tour.welcome.body')}</p>
                <ul className="tour-meta">
                  <li>{t('tour.stepCount', { count: steps.length })}</li>
                  <li>{t('tour.duration', { count: tourSeconds(steps.length) })}</li>
                </ul>
              </div>
            )}
          </div>
          <div className="tour-actions">
            {!(step && last) && (
              <button type="button" className="tour-skip" onClick={() => skip('button')}>
                {t('tour.skip')}
              </button>
            )}
            <div className="tour-nav">
              {at > 0 && (
                <button type="button" className="ghost" onClick={back}>
                  {t('tour.back')}
                </button>
              )}
              <button ref={primaryRef} type="button" className="primary" onClick={next}>
                {step ? (last ? t('tour.done') : t('tour.next')) : t('tour.welcome.start')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
