import { AlertTriangle, CheckCircle2, Clock, HelpCircle, ShieldAlert, WifiOff, XCircle } from 'lucide-react';

export type CanonicalConnectionState =
  | 'NOT_CONFIGURED'
  | 'CONFIGURED_UNVERIFIED'
  | 'CONNECTED_VERIFIED'
  | 'PERMISSION_REQUIRED'
  | 'TOKEN_EXPIRED'
  | 'DEGRADED'
  | 'SYNCING'
  | 'OFFLINE'
  | 'DISCONNECTED'
  | 'ON_HOLD'
  | 'EXCLUDED'
  | 'UNKNOWN';

export type ExplicitConnectionDisplayStatus =
  | 'Not configured'
  | 'Verification pending'
  | 'Authentication failed'
  | 'Permission missing'
  | 'Connected — awaiting initial sync'
  | 'Connected — synchronized'
  | 'Degraded'
  | 'Reauthorization required'
  | 'On hold'
  | 'Excluded';

export function formatCanonicalStateLabel(state: string): string {
  // Pass through exact Phase 3 display statuses verbatim
  const trimmed = String(state || '').trim();
  const exactDisplaySet = new Set<string>([
    'Not configured',
    'Verification pending',
    'Authentication failed',
    'Permission missing',
    'Connected — awaiting initial sync',
    'Connected — synchronized',
    'Degraded',
    'Reauthorization required',
  ]);
  if (exactDisplaySet.has(trimmed)) return trimmed;

  switch (trimmed.toUpperCase()) {
    case 'ON_HOLD':
    case 'ON HOLD':
      return 'On hold';
    case 'EXCLUDED':
      return 'Excluded';
    case 'CONNECTED_VERIFIED':
    case 'CONNECTED':
      return 'Connected — synchronized';
    case 'CONFIGURED_UNVERIFIED':
      return 'Verification pending';
    case 'NOT_CONFIGURED':
    case 'DISCONNECTED':
      return 'Not configured';
    case 'PERMISSION_REQUIRED':
    case 'ACTION_REQUIRED':
      return 'Permission missing';
    case 'TOKEN_EXPIRED':
    case 'EXPIRED':
      return 'Reauthorization required';
    case 'DEGRADED':
    case 'OFFLINE':
      return 'Degraded';
    case 'SYNCING':
      return 'Connected — awaiting initial sync';
    default:
      return 'Verification pending';
  }
}

export function ConnectionStatusBadge({
  displayStatus,
  canonicalState,
  legacyState,
}: {
  displayStatus?: ExplicitConnectionDisplayStatus | string | null;
  canonicalState?: string | null;
  legacyState?: string | null;
}) {
  const label = formatCanonicalStateLabel(displayStatus || canonicalState || legacyState || 'UNKNOWN');

  if (label === 'Connected — synchronized') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (label === 'Connected — awaiting initial sync') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 dark:text-blue-400">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (
    label === 'Reauthorization required' ||
    label === 'Permission missing' ||
    label === 'Authentication failed'
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-400">
        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (label === 'Degraded') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-400">
        <WifiOff className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (label === 'Verification pending') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (label === 'Not configured') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6B5142] dark:text-[#D4C2AD]">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6B5142] dark:text-[#D4C2AD]">
      <HelpCircle className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
}
