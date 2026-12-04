export type BadgeTone = 'healthy' | 'warning' | 'critical' | 'neutral';

interface StatusBadgeProps {
  tone: BadgeTone;
  label: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  healthy: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  warning: 'bg-amber-100 text-amber-800 border-amber-200',
  critical: 'bg-red-100 text-red-800 border-red-200',
  neutral: 'bg-stone-100 text-stone-700 border-stone-200',
};

export function StatusBadge({ tone, label }: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONE_CLASSES[tone]}`}
    >
      {label}
    </span>
  );
}
