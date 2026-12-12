import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  DEFAULT_TABLE_SCROLL_BREAKPOINT,
  useTableHorizontalScroll,
} from '../hooks/useScreenSize';

export interface ResponsiveTableContainerProps {
  children: ReactNode;
  /** Optional classes applied to the outer container (e.g., border, rounded corners, top padding). */
  className?: string;
  /** Optional classes applied directly to the inner scrollport (e.g., max-h-72 overflow-y-auto). */
  scrollClassName?: string;
  /** Screen width threshold (px) below which horizontal scrolling is conditionally enabled. Defaults to 1024px. */
  scrollBreakpoint?: number;
  /** Accessible label for keyboard-scrollable table region. */
  ariaLabel?: string;
}

/**
 * Wraps data tables to conditionally enable horizontal scrolling based on detected screen size
 * (and gracefully guards against unexpected container overflow on wide screens), preserving
 * parent layout integrity and keeping small screens decluttered.
 */
export function ResponsiveTableContainer({
  children,
  className = '',
  scrollClassName = '',
  scrollBreakpoint = DEFAULT_TABLE_SCROLL_BREAKPOINT,
  ariaLabel,
}: ResponsiveTableContainerProps) {
  const { enableHorizontalScroll, screenWidth } = useTableHorizontalScroll(scrollBreakpoint);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [hasContentOverflow, setHasContentOverflow] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const measureOverflow = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const overflowPx = el.scrollWidth - el.clientWidth;
    const overflowing = overflowPx > 2;
    setHasContentOverflow(overflowing);
    if (!overflowing) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    measureOverflow();

    const handleScroll = () => measureOverflow();
    el.addEventListener('scroll', handleScroll, { passive: true });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => measureOverflow());
      observer.observe(el);
      const tableEl = el.querySelector('table');
      if (tableEl) {
        observer.observe(tableEl);
      }
    }

    return () => {
      el.removeEventListener('scroll', handleScroll);
      observer?.disconnect();
    };
  }, [measureOverflow, screenWidth, enableHorizontalScroll]);

  // Phones: label every cell from its column header so CSS can reflow rows into compact cards.
  // Presentation only — rows, sorting and actions are untouched; desktop table markup is unchanged.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    let frame = 0;
    const labelCells = () => {
      root.querySelectorAll<HTMLTableElement>('table').forEach((table) => {
        if (table.hasAttribute('data-no-cards')) return;
        const headerRows = table.querySelectorAll('thead tr');
        if (headerRows.length !== 1 || table.querySelector('thead [colspan], thead [rowspan], tbody [rowspan]')) return;
        const heads = Array.from(headerRows[0].children).map((th) => (th.textContent || '').trim());
        if (!heads.some(Boolean)) return;
        table.setAttribute('data-stacked', 'true');
        table.querySelectorAll('tbody tr').forEach((row) => {
          Array.from(row.children).forEach((cell, i) => {
            if (cell.tagName === 'TD') cell.setAttribute('data-label', heads[i] || '');
          });
        });
      });
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(labelCells);
    };
    labelCells();
    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(schedule) : null;
    mo?.observe(root, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      mo?.disconnect();
    };
  }, []);

  const isScrollEnabled = enableHorizontalScroll || hasContentOverflow;

  return (
    <div
      className={`relative w-full max-w-full min-w-0 ${className}`.trim()}
      data-responsive-table="true"
      data-horizontal-scroll={isScrollEnabled ? 'enabled' : 'disabled'}
    >
      <div
        ref={scrollRef}
        tabIndex={isScrollEnabled && hasContentOverflow ? 0 : undefined}
        role={ariaLabel ? 'region' : undefined}
        aria-label={ariaLabel}
        className={[
          'w-full max-w-full min-w-0',
          isScrollEnabled
            ? 'overflow-x-auto overscroll-x-contain [&_thead_th]:whitespace-nowrap'
            : 'overflow-x-visible',
          scrollClassName,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {children}
      </div>

      {/* Subtle edge fade indicators only when horizontal scroll is active and additional columns lie off-screen */}
      {isScrollEnabled && canScrollLeft && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-5 bg-gradient-to-r from-black/10 to-transparent dark:from-black/35"
        />
      )}
      {isScrollEnabled && canScrollRight && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-black/10 to-transparent dark:from-black/35"
        />
      )}
    </div>
  );
}
