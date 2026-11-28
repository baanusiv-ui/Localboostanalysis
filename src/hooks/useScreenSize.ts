import { useSyncExternalStore } from 'react';

export type ScreenBreakpoint = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';

export const SCREEN_BREAKPOINTS = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  '2xl': 1536,
} as const;

/**
 * Viewport width threshold below which data tables conditionally enable horizontal scrolling
 * so multi-column tables stay legible and decluttered without breaking page layout integrity.
 */
export const DEFAULT_TABLE_SCROLL_BREAKPOINT = SCREEN_BREAKPOINTS.lg;

export interface ScreenSizeState {
  width: number;
  height: number;
  breakpoint: ScreenBreakpoint;
  isMobile: boolean;
  isTablet: boolean;
  isCompactScreen: boolean;
  isDesktop: boolean;
  isWideDesktop: boolean;
  shouldScrollTables: boolean;
}

export function resolveScreenBreakpoint(width: number): ScreenBreakpoint {
  if (width >= SCREEN_BREAKPOINTS['2xl']) return '2xl';
  if (width >= SCREEN_BREAKPOINTS.xl) return 'xl';
  if (width >= SCREEN_BREAKPOINTS.lg) return 'lg';
  if (width >= SCREEN_BREAKPOINTS.md) return 'md';
  if (width >= SCREEN_BREAKPOINTS.sm) return 'sm';
  return 'xs';
}

export function computeScreenSize(
  width: number,
  height: number,
  tableScrollBreakpoint: number = DEFAULT_TABLE_SCROLL_BREAKPOINT
): ScreenSizeState {
  const safeWidth = Number.isFinite(width) && width > 0 ? Math.round(width) : 1280;
  const safeHeight = Number.isFinite(height) && height > 0 ? Math.round(height) : 800;
  const breakpoint = resolveScreenBreakpoint(safeWidth);

  return {
    width: safeWidth,
    height: safeHeight,
    breakpoint,
    isMobile: safeWidth < SCREEN_BREAKPOINTS.sm,
    isTablet: safeWidth >= SCREEN_BREAKPOINTS.sm && safeWidth < SCREEN_BREAKPOINTS.lg,
    isCompactScreen: safeWidth < SCREEN_BREAKPOINTS.lg,
    isDesktop: safeWidth >= SCREEN_BREAKPOINTS.lg,
    isWideDesktop: safeWidth >= SCREEN_BREAKPOINTS.xl,
    shouldScrollTables: safeWidth < tableScrollBreakpoint,
  };
}

const SERVER_FALLBACK_SNAPSHOT: ScreenSizeState = computeScreenSize(1280, 800);

let currentSnapshot: ScreenSizeState =
  typeof window !== 'undefined'
    ? computeScreenSize(window.innerWidth, window.innerHeight)
    : SERVER_FALLBACK_SNAPSHOT;

const listeners = new Set<() => void>();
let isListening = false;
let rafId: number | null = null;

function updateSnapshotFromWindow() {
  if (typeof window === 'undefined') return;
  const nextWidth = window.innerWidth;
  const nextHeight = window.innerHeight;
  if (nextWidth === currentSnapshot.width && nextHeight === currentSnapshot.height) {
    return;
  }
  currentSnapshot = computeScreenSize(nextWidth, nextHeight);
  for (const listener of listeners) {
    listener();
  }
}

function handleWindowResize() {
  if (typeof window === 'undefined') return;
  if (rafId !== null) return;
  rafId = window.requestAnimationFrame(() => {
    rafId = null;
    updateSnapshotFromWindow();
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window !== 'undefined' && !isListening) {
    isListening = true;
    updateSnapshotFromWindow();
    window.addEventListener('resize', handleWindowResize, { passive: true });
    window.addEventListener('orientationchange', handleWindowResize, { passive: true });
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && isListening && typeof window !== 'undefined') {
      isListening = false;
      window.removeEventListener('resize', handleWindowResize);
      window.removeEventListener('orientationchange', handleWindowResize);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }
  };
}

function getSnapshot(): ScreenSizeState {
  return currentSnapshot;
}

function getServerSnapshot(): ScreenSizeState {
  return SERVER_FALLBACK_SNAPSHOT;
}

/**
 * Shared responsive viewport hook backed by a single rAF-throttled window listener.
 */
export function useScreenSize(): ScreenSizeState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * Hook specifically for data tables to conditionally enable horizontal scrolling
 * below the configured screen breakpoint while keeping wide desktop tables uncluttered.
 */
export function useTableHorizontalScroll(
  scrollBreakpointPx: number = DEFAULT_TABLE_SCROLL_BREAKPOINT
): {
  enableHorizontalScroll: boolean;
  isCompactScreen: boolean;
  isMobile: boolean;
  breakpoint: ScreenBreakpoint;
  screenWidth: number;
} {
  const screen = useScreenSize();
  return {
    enableHorizontalScroll: screen.width < scrollBreakpointPx,
    isCompactScreen: screen.isCompactScreen,
    isMobile: screen.isMobile,
    breakpoint: screen.breakpoint,
    screenWidth: screen.width,
  };
}
