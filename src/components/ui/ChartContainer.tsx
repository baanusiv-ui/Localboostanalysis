import type { ReactNode } from 'react';

export interface ChartContainerProps {
  title: string;
  subtitle?: string;
  state: 'ready' | 'loading' | 'empty' | 'disconnected' | 'error';
  emptyMessage?: string;
  errorMessage?: string;
  children?: ReactNode;
}

export function ChartContainer({
  title,
  subtitle,
  state,
  emptyMessage = 'No data available for the selected range.',
  errorMessage = 'Failed to load chart data.',
  children,
}: ChartContainerProps) {
  return (
    <section className="rounded-xl border border-paanagam-200 bg-white p-5 shadow-sm">
      <div className="mb-4">
        <h3 className="text-base font-semibold text-paanagam-900">{title}</h3>
        {subtitle && <p className="mt-0.5 text-xs text-stone-500">{subtitle}</p>}
      </div>

      <div className="flex min-h-[220px] items-center justify-center rounded-lg border border-dashed border-stone-200 bg-stone-50/60 p-4">
        {state === 'loading' && (
          <div className="h-32 w-full animate-pulse rounded bg-stone-200" />
        )}
        {state === 'error' && (
          <p className="text-sm font-medium text-red-600">{errorMessage}</p>
        )}
        {(state === 'empty' || state === 'disconnected') && (
          <p className="text-center text-sm text-stone-500">{emptyMessage}</p>
        )}
        {state === 'ready' && children}
      </div>
    </section>
  );
}
