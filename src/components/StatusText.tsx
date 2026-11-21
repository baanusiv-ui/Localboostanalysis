import { AlertCircle, CheckCircle2, Clock, Ban, HelpCircle } from 'lucide-react';

const STATUS_MAP: Record<
  string,
  { label: string; colorClass: string; icon: 'check' | 'clock' | 'alert' | 'ban' | 'help' }
> = {
  connected: { label: 'Connected', colorClass: 'text-emerald-700', icon: 'check' },
  approved: { label: 'Approved', colorClass: 'text-emerald-700', icon: 'check' },
  published: { label: 'Published', colorClass: 'text-emerald-700', icon: 'check' },
  accepted: { label: 'Accepted', colorClass: 'text-emerald-700', icon: 'check' },
  pass: { label: 'Verified', colorClass: 'text-emerald-700', icon: 'check' },
  active: { label: 'Active', colorClass: 'text-emerald-700', icon: 'check' },
  success: { label: 'Success', colorClass: 'text-emerald-700', icon: 'check' },
  pending_approval: { label: 'Pending Approval', colorClass: 'text-amber-700', icon: 'clock' },
  ready_for_review: { label: 'Ready for Review', colorClass: 'text-amber-700', icon: 'clock' },
  pending: { label: 'Pending Review', colorClass: 'text-amber-700', icon: 'clock' },
  publishing: { label: 'Publishing', colorClass: 'text-blue-700', icon: 'clock' },
  draft: { label: 'Draft', colorClass: 'text-slate-600', icon: 'clock' },
  planned: { label: 'Planned', colorClass: 'text-slate-600', icon: 'clock' },
  warning: { label: 'Needs Attention', colorClass: 'text-amber-700', icon: 'alert' },
  expired: { label: 'Token Expired', colorClass: 'text-red-700', icon: 'alert' },
  failed: { label: 'Failed', colorClass: 'text-red-700', icon: 'alert' },
  fail: { label: 'Missing', colorClass: 'text-red-700', icon: 'alert' },
  error: { label: 'Error', colorClass: 'text-red-700', icon: 'alert' },
  rejected: { label: 'Rejected', colorClass: 'text-red-700', icon: 'ban' },
  cancelled: { label: 'Cancelled', colorClass: 'text-slate-500', icon: 'ban' },
  disconnected: { label: 'Disconnected', colorClass: 'text-slate-500', icon: 'ban' },
  unavailable: { label: 'Unavailable', colorClass: 'text-slate-500', icon: 'help' },
};

export function StatusText({ status, customLabel }: { status: string; customLabel?: string }) {
  const entry = STATUS_MAP[status] || {
    label: status,
    colorClass: 'text-slate-600',
    icon: 'help',
  };

  const IconComp =
    entry.icon === 'check'
      ? CheckCircle2
      : entry.icon === 'clock'
        ? Clock
        : entry.icon === 'alert'
          ? AlertCircle
          : entry.icon === 'ban'
            ? Ban
            : HelpCircle;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${entry.colorClass}`}>
      <IconComp className="w-3.5 h-3.5 shrink-0" />
      <span>{customLabel || entry.label}</span>
    </span>
  );
}
