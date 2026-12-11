import { useEffect, useRef, useState, type ReactNode, type TouchEvent as ReactTouchEvent } from 'react';

export type PagePanel = {
  id: string;
  /** Accessible name for this layer, e.g. "AI Chat". */
  label: string;
  node: ReactNode;
};

export type PageTransitionKind = 'push' | 'pop' | 'none';

type PageStackProps = {
  activeId: string;
  /**
   * How the active page arrived:
   * - push: the new page slides in from the right, over the page beneath it.
   * - pop: the current top page slides away to the right, revealing the page beneath.
   * - none: instant (used for the very first paint).
   */
  transition: PageTransitionKind;
  panels: PagePanel[];
  /** Called when the user swipes the top page to the right to reveal the page beneath. */
  onSwipeBack?: () => void;
  className?: string;
};

/** Keep in sync with the .genius-page-enter / .genius-page-leave durations in index.css. */
const SLIDE_MS = 420;

/**
 * The sliding page viewport.
 *
 * Every page that has been visited stays mounted, stacked in one container, so switching
 * pages never destroys scroll position, drafts or in-progress work. The active page is the
 * top layer (opaque, interactive); the pages beneath it stay laid out underneath and can be
 * revealed by sliding the top page away.
 */
export function PageStack({
  activeId,
  transition,
  panels,
  onSwipeBack,
  className = '',
}: PageStackProps) {
  const previousActive = useRef(activeId);
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const touchStart = useRef<{ x: number; y: number; ignore: boolean } | null>(null);

  useEffect(() => {
    const previous = previousActive.current;
    previousActive.current = activeId;

    if (previous === activeId || transition === 'none') {
      setEnteringId(null);
      setLeavingId(null);
      return;
    }

    setEnteringId(transition === 'push' ? activeId : null);
    setLeavingId(transition === 'pop' ? previous : null);

    // The animation classes are removed afterwards so no transform is left behind:
    // a lingering transform would re-anchor any fixed-position modal to this layer.
    const timer = window.setTimeout(() => {
      setEnteringId(null);
      setLeavingId(null);
    }, SLIDE_MS);

    return () => window.clearTimeout(timer);
  }, [activeId, transition]);

  const handleTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (!onSwipeBack) return;
    const touch = event.touches[0];
    if (!touch) return;
    touchStart.current = {
      x: touch.clientX,
      y: touch.clientY,
      ignore: isInsideHorizontalScroller(event.target),
    };
  };

  const handleTouchEnd = (event: ReactTouchEvent<HTMLDivElement>) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || start.ignore || !onSwipeBack) return;

    const touch = event.changedTouches[0];
    if (!touch) return;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    // A deliberate, mostly horizontal swipe to the right reveals the page beneath.
    if (dx < 88) return;
    if (Math.abs(dy) > 56) return;
    if (Math.abs(dx) < Math.abs(dy) * 1.6) return;

    onSwipeBack();
  };

  return (
    <div
      className={`relative h-full w-full overflow-hidden ${className}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {panels.map((panel) => {
        const isActive = panel.id === activeId;
        const isEntering = enteringId === panel.id;
        const isLeaving = leavingId === panel.id;

        return (
          <section
            key={panel.id}
            aria-label={panel.label}
            aria-hidden={isActive ? undefined : true}
            inert={!isActive}
            data-page-id={panel.id}
            data-page-active={isActive ? 'true' : 'false'}
            className={[
              'absolute inset-0 h-full w-full overflow-hidden',
              'bg-[#FFFDF9] dark:bg-[#211B1B]',
              isLeaving ? 'z-30' : isActive ? 'z-20' : 'z-10',
              isActive ? '' : 'pointer-events-none',
              isEntering ? 'genius-page-enter' : '',
              isLeaving ? 'genius-page-leave' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {panel.node}
          </section>
        );
      })}
    </div>
  );
}

/** Swipes that start inside a horizontally scrollable strip (chip rows) must keep scrolling. */
function isInsideHorizontalScroller(target: EventTarget | null): boolean {
  let element = target instanceof Element ? target : null;
  let depth = 0;

  while (element && depth < 8) {
    if (element.scrollWidth > element.clientWidth + 12) {
      const overflowX = window.getComputedStyle(element).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll') return true;
    }
    element = element.parentElement;
    depth += 1;
  }

  return false;
}

export default PageStack;
