import { StatusBadge, type BadgeTone } from './StatusBadge';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  statusTone?: BadgeTone;
  statusLabel?: string;
  lastSyncedAt?: string | null;
}

export function PageHeader({
  title,
  subtitle,
  statusTone = 'neutral',
  statusLabel = 'Disconnected',
  lastSyncedAt,
}: PageHeaderProps) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-paanagam-200 pb-4">
      <div>
        <div className="flex items-center gap-3">
          <h2 className="text-xl font-bold text-paanagam-900">{title}</h2>
          <StatusBadge tone={statusTone} label={statusLabel} />
        </div>
        {subtitle && <p className="mt-1 text-sm text-stone-600">{subtitle}</p>}
      </div>
      <div className="text-xs text-stone-500">
        Last sync: {lastSyncedAt ?? 'Not yet synchronized'}
      </div>
    </div>
  );
}
