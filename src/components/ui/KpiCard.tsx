import type { ReactNode } from 'react';

export interface KpiCardProps {
  title: string;
  value?: string;
  subtitle?: string;
  icon?: ReactNode;
  state: 'ready' | 'loading' | 'disconnected' | 'error';
  errorMessage?: string;
}

export function KpiCard({
  title,
  value,
  subtitle,
  icon,
  state,
  errorMessage,
}: KpiCardProps) {
  return (
    <div className="rounded-xl border border-paanagam-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wide text-stone-500">
          {title}
        </span>
        {icon && <span className="text-paanagam-700">{icon}</span>}
      </div>

      <div className="mt-3">
        {state === 'loading' && (
          <div className="h-7 w-24 animate-pulse rounded bg-stone-200" />
        )}
        {state === 'error' && (
          <p className="text-sm font-medium text-red-600">
            {errorMessage ?? 'Error loading metric'}
          </p>
        )}
        {state === 'disconnected' && (
          <p className="text-2xl font-semibold text-stone-400">—</p>
        )}
        {state === 'ready' && (
          <p className="text-2xl font-bold text-stone-900">{value ?? '—'}</p>
        )}
      </div>

      {subtitle && (
        <p className="mt-1.5 text-xs text-stone-500">{subtitle}</p>
      )}
    </div>
  );
}
