import { useId, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, CircleSlash, History, Inbox, Loader2, Minus, RefreshCw, TrendingDown, TrendingUp, Unplug, type LucideIcon } from 'lucide-react';
import type { DataState } from '../../lib/dataState';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

/* ───────────────────────── Surfaces ───────────────────────── */

export const cardClass =
  'rounded-2xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] shadow-sm';

export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return <div aria-hidden="true" className={`rounded-md bg-[#EFE6D2] dark:bg-[#3E2B21] motion-safe:animate-pulse ${className}`} />;
}

/* ───────────────────────── States ───────────────────────── */

export type StateKind = 'loading' | 'empty' | 'error' | 'unavailable';

export interface StateBlockProps {
  kind: StateKind;
  title?: string;
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
}

const STATE_DEFAULTS: Record<StateKind, { title: string; message: string }> = {
  loading: { title: 'Loading…', message: '' },
  empty: { title: 'Nothing here yet', message: 'No records match this view.' },
  error: { title: 'Something went wrong', message: 'This section could not be loaded.' },
  unavailable: { title: 'Not available', message: 'This data source is not connected or has not reported yet.' },
};

/** One consistent loading / empty / error / unavailable block. Never renders unavailable data as zero. */
export function StateBlock({ kind, title, message, onRetry, retryLabel = 'Try again' }: StateBlockProps) {
  const d = STATE_DEFAULTS[kind];
  if (kind === 'loading') {
    return (
      <div role="status" aria-live="polite" aria-busy="true" className={`${cardClass} p-4 space-y-3`}>
        <span className="sr-only">{title ?? d.title}</span>
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-5/6" />
      </div>
    );
  }
  const Icon = kind === 'error' ? AlertTriangle : Inbox;
  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      data-state={kind}
      className={`${cardClass} p-6 flex flex-col items-center text-center gap-2`}
    >
      <Icon
        className={`w-6 h-6 ${kind === 'error' ? 'text-rose-700 dark:text-rose-400' : 'text-[#6B5142] dark:text-[#D4C2AD]'}`}
        aria-hidden="true"
      />
      <p className="text-sm font-semibold text-[#3E2723] dark:text-[#FFF8E7] break-words">{title ?? d.title}</p>
      <p className="text-sm text-[#6B5142] dark:text-[#D4C2AD] break-words max-w-md">{message ?? d.message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 min-h-[44px] px-4 inline-flex items-center gap-2 rounded-xl bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-sm font-medium cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" /> {retryLabel}
        </button>
      )}
    </div>
  );
}

/* ───────────────────────── Data state ───────────────────────── */

const DATA_STATE: Record<DataState, { label: string; Icon: LucideIcon; tone: string }> = {
  loading: { label: 'Loading', Icon: Loader2, tone: 'border-sky-300 dark:border-sky-800 text-sky-800 dark:text-sky-300' },
  verified: { label: 'Verified', Icon: CheckCircle2, tone: 'border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300' },
  stale: { label: 'Stale', Icon: History, tone: 'border-amber-400 dark:border-amber-800 text-amber-900 dark:text-amber-300' },
  not_connected: { label: 'Not connected', Icon: Unplug, tone: 'border-[#D9CBB0] dark:border-[#4A3328] border-dashed text-[#6B5142] dark:text-[#D4C2AD]' },
  unavailable: { label: 'Unavailable', Icon: CircleSlash, tone: 'border-[#D9CBB0] dark:border-[#4A3328] border-dashed text-[#6B5142] dark:text-[#D4C2AD]' },
};

/** Icon + word, so the state never depends on colour alone. */
export function DataStateChip({ state, label, detail }: { state: DataState; label?: string; detail?: string }) {
  const { label: word, Icon, tone } = DATA_STATE[state];
  return (
    <span data-data-state={state} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${tone}`}>
      <Icon className={`w-3.5 h-3.5 shrink-0 ${state === 'loading' ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
      <span className="break-words">
        {label ? `${label}: ` : ''}<strong className="font-semibold">{word}</strong>
        {detail ? ` · ${detail}` : ''}
      </span>
    </span>
  );
}

/* ───────────────────────── KPI card ───────────────────────── */

export interface KpiCardProps {
  label: string;
  /** null / undefined = the source has no value; rendered as "Not available", never as 0. */
  value: string | number | null | undefined;
  unit?: string;
  /** Percent or absolute change supplied by the existing data source. Omit when unknown. */
  trend?: { direction: 'up' | 'down' | 'flat'; label: string; goodWhen?: 'up' | 'down' };
  /** Freshness text from existing data, e.g. "Updated 10:42". */
  freshness?: string;
  loading?: boolean;
  onClick?: () => void;
}

export function KpiCard({ label, value, unit, trend, freshness, loading, onClick }: KpiCardProps) {
  const body = (
    <>
      <p className="text-xs font-medium text-[#6B5142] dark:text-[#D4C2AD] break-words">{label}</p>
      {loading ? (
        <Skeleton className="mt-2 h-7 w-20" />
      ) : value === null || value === undefined || value === '' ? (
        <p className="mt-1 text-base font-medium text-[#6B5142] dark:text-[#D4C2AD]">Not available</p>
      ) : (
        <p className="mt-0.5 text-2xl font-bold tabular-nums text-[#3E2723] dark:text-[#FFF8E7] break-words">
          {value}
          {unit && <span className="ml-1 text-sm font-medium text-[#6B5142] dark:text-[#D4C2AD]">{unit}</span>}
        </p>
      )}
      {trend && !loading && <TrendIndicator {...trend} />}
      {freshness && !loading && <p className="mt-1 text-[11px] text-[#6B5142] dark:text-[#C5AE96]">{freshness}</p>}
    </>
  );
  const cls = `${cardClass} p-3.5 text-left min-w-0 w-full`;
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} min-h-[44px] cursor-pointer`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function TrendIndicator({ direction, label, goodWhen = 'up' }: NonNullable<KpiCardProps['trend']>) {
  const Icon = direction === 'up' ? TrendingUp : direction === 'down' ? TrendingDown : Minus;
  const good = direction === 'flat' ? null : direction === goodWhen;
  const tone =
    good === null
      ? 'text-[#6B5142] dark:text-[#D4C2AD]'
      : good
        ? 'text-emerald-700 dark:text-emerald-400'
        : 'text-rose-700 dark:text-rose-400';
  const word = direction === 'up' ? 'Up' : direction === 'down' ? 'Down' : 'Unchanged';
  return (
    <p className={`mt-1 inline-flex items-center gap-1 text-xs font-semibold ${tone}`}>
      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
      <span className="sr-only">{word}: </span>
      {label}
    </p>
  );
}

export function KpiGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3">{children}</div>;
}

/* ───────────────────────── Chart container ───────────────────────── */

export interface ChartCardProps {
  title: string;
  description?: string;
  freshness?: string;
  /** Plain-language text alternative for the chart (screen readers + collapsed fallback). */
  summary?: string;
  actions?: ReactNode;
  children: ReactNode;
}

/** Responsive chart frame. Charts themselves (D3 / Recharts) are passed in unchanged. */
export function ChartCard({ title, description, freshness, summary, actions, children }: ChartCardProps) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-t`} className={`${cardClass} p-3.5 sm:p-4 min-w-0`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={`${id}-t`} className="text-sm font-semibold text-[#3E2723] dark:text-[#FFF8E7] break-words">
            {title}
          </h3>
          {description && <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] break-words">{description}</p>}
        </div>
        {actions}
      </div>
      <div className="mt-3 min-w-0 w-full overflow-hidden" role="img" aria-label={summary ?? title}>
        {children}
      </div>
      {summary && <p className="sr-only">{summary}</p>}
      {freshness && <p className="mt-2 text-[11px] text-[#6B5142] dark:text-[#C5AE96]">{freshness}</p>}
    </section>
  );
}

/** Collapsible secondary information (native <details> → keyboard and screen-reader friendly). */
export function Disclosure({ summary, children, defaultOpen = false }: { summary: string; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details open={defaultOpen} className={`${cardClass} group`}>
      <summary className="min-h-[44px] flex items-center justify-between gap-3 px-4 py-2.5 text-sm font-semibold text-[#3E2723] dark:text-[#FFF8E7] cursor-pointer list-none">
        <span className="break-words min-w-0">{summary}</span>
        <ChevronRight className="w-4 h-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden="true" />
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}

/* ───────────────────────── Date range ───────────────────────── */

export interface DateRangeOption<T extends string> {
  id: T;
  label: string;
}

export function DateRangeControl<T extends string>({
  value,
  onChange,
  options,
  ariaLabel = 'Date range',
}: {
  value: T;
  onChange: (id: T) => void;
  options: readonly DateRangeOption<T>[];
  ariaLabel?: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex p-0.5 rounded-xl bg-[#F1E8D4] dark:bg-[#2C1E17]">
      {options.map((o) => {
        const active = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.id)}
            className={`min-h-[44px] px-3 rounded-[10px] text-xs cursor-pointer ${
              active
                ? 'bg-white dark:bg-[#4A3328] text-[#3E2723] dark:text-[#FFF8E7] font-semibold shadow-sm'
                : 'text-[#6B5142] dark:text-[#D4C2AD] font-medium'
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ───────────────────── Settings-style grouped rows ───────────────────── */

export function SettingsGroup({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      {title && (
        <h3 className="px-1 pb-1.5 text-xs font-semibold uppercase tracking-wide text-[#6B5142] dark:text-[#D4C2AD]">{title}</h3>
      )}
      <ul className={`${cardClass} overflow-hidden divide-y divide-[#E8DEC8] dark:divide-[#3E2B21]`}>{children}</ul>
      {footer && <p className="px-1 pt-1.5 text-xs text-[#6B5142] dark:text-[#C5AE96] break-words">{footer}</p>}
    </section>
  );
}

export interface SettingsRowProps {
  icon?: LucideIcon;
  /** Brand/accent hex for the icon tile. */
  accent?: string;
  title: string;
  /** Account info or description. Never pass secrets/tokens. */
  subtitle?: string;
  /** Trailing status node, e.g. <ConnectionStatusBadge />. */
  status?: ReactNode;
  /** Last verified / synchronized text — only when the data source provides it. */
  verifiedAt?: string;
  onClick?: () => void;
  /** Secondary detail text/nodes (health message, errors) rendered under the row. */
  details?: ReactNode;
  /** Extra existing actions (reconnect / retry) rendered under the row. */
  actions?: ReactNode;
}

export function SettingsRow({ icon: Icon, accent = '#D97706', title, subtitle, status, verifiedAt, onClick, details, actions }: SettingsRowProps) {
  const inner = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0 w-full">
      {Icon && (
        <span
          aria-hidden="true"
          className="shrink-0 w-8 h-8 rounded-lg inline-flex items-center justify-center text-white"
          style={{ backgroundColor: accent }}
        >
          <Icon className="w-4 h-4" />
        </span>
      )}
      <span className="min-w-0 flex-1 basis-44 text-left">
        <span className="block text-[15px] font-medium text-[#3E2723] dark:text-[#FFF8E7] break-words">{title}</span>
        {subtitle && <span className="block text-xs text-[#6B5142] dark:text-[#D4C2AD] break-words">{subtitle}</span>}
        {verifiedAt && <span className="block text-[11px] text-[#6B5142] dark:text-[#C5AE96]">Last verified {verifiedAt}</span>}
      </span>
      {(status || onClick) && (
        <span className="ml-auto flex items-center gap-1.5 shrink-0 text-right">
          {status}
          {onClick && <ChevronRight className="w-4 h-4 shrink-0 text-[#6B5142] dark:text-[#C5AE96]" aria-hidden="true" />}
        </span>
      )}
    </div>
  );
  return (
    <li>
      {onClick ? (
        <button type="button" onClick={onClick} className="w-full min-h-[56px] px-4 py-2.5 cursor-pointer text-left">
          {inner}
        </button>
      ) : (
        <div className="min-h-[56px] px-4 py-2.5 flex items-center">{inner}</div>
      )}
      {details && <div className="px-4 pb-2 space-y-1.5">{details}</div>}
      {actions && <div className="px-4 pb-3 flex flex-wrap gap-2">{actions}</div>}
    </li>
  );
}

/* ───────────────────────── Forms ───────────────────────── */

export const inputClass =
  'w-full min-h-[44px] rounded-xl border border-[#D9CBB0] dark:border-[#4A3328] bg-white dark:bg-[#17100C] px-3 text-base text-[#3E2723] dark:text-[#FFF8E7] placeholder:text-[#6B5142]/70 dark:placeholder:text-[#C5AE96]/70 aria-[invalid=true]:border-rose-600';

export const buttonPrimaryClass =
  'min-h-[44px] px-4 inline-flex items-center justify-center gap-2 rounded-xl bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-sm font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export const buttonSecondaryClass =
  'min-h-[44px] px-4 inline-flex items-center justify-center gap-2 rounded-xl border border-[#D9CBB0] dark:border-[#4A3328] text-[#3E2723] dark:text-[#FFF8E7] text-sm font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

/** Label + control + hint/error wiring. Pass the generated ids to the control via render-prop. */
export function FormField({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (a11y: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode;
}) {
  const id = useId();
  const describedBy = [hint ? `${id}-h` : '', error ? `${id}-e` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className="space-y-1.5 min-w-0">
      <label htmlFor={id} className="block text-sm font-medium text-[#3E2723] dark:text-[#FFF8E7]">
        {label}
      </label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {hint && !error && (
        <p id={`${id}-h`} className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-e`} role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
          {error}
        </p>
      )}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="min-h-[44px] min-w-[52px] inline-flex items-center justify-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
    >
      <span
        aria-hidden="true"
        className={`relative inline-block w-[51px] h-[31px] rounded-full transition-colors motion-reduce:transition-none ${
          checked ? 'bg-emerald-600' : 'bg-[#B9A88F] dark:bg-[#5B4335]'
        }`}
      >
        <span
          className={`absolute top-[2px] left-[2px] w-[27px] h-[27px] rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${
            checked ? 'translate-x-5' : ''
          }`}
        />
      </span>
    </button>
  );
}

/* ───────────────── Table → cards on phones ───────────────── */

export interface ResponsiveColumn<Row> {
  key: string;
  header: string;
  render: (row: Row) => ReactNode;
  /** The first primary column becomes the card title on phones. */
  primary?: boolean;
  hideOnMobile?: boolean;
  align?: 'left' | 'right';
}

/**
 * Desktop (md+) keeps a real table inside ResponsiveTableContainer; phones get compact cards.
 * Only presentation — rows, sorting and actions come from the caller's existing data.
 */
export function ResponsiveDataList<Row>({
  columns,
  rows,
  getKey,
  ariaLabel,
  empty,
}: {
  columns: readonly ResponsiveColumn<Row>[];
  rows: readonly Row[];
  getKey: (row: Row, index: number) => string;
  ariaLabel: string;
  empty?: ReactNode;
}) {
  if (rows.length === 0) return <>{empty ?? <StateBlock kind="empty" />}</>;
  const primary = columns.find((c) => c.primary) ?? columns[0];
  const secondary = columns.filter((c) => c !== primary && !c.hideOnMobile);
  return (
    <>
      <ul aria-label={ariaLabel} data-responsive-view="cards" className="md:hidden space-y-2">
        {rows.map((row, i) => (
          <li key={getKey(row, i)} className={`${cardClass} p-3.5`}>
            <div className="text-sm font-semibold text-[#3E2723] dark:text-[#FFF8E7] break-words">{primary.render(row)}</div>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
              {secondary.map((c) => (
                <div key={c.key} className="min-w-0">
                  <dt className="text-[11px] text-[#6B5142] dark:text-[#C5AE96]">{c.header}</dt>
                  <dd className="text-sm text-[#3E2723] dark:text-[#FFF8E7] break-words">{c.render(row)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <div className="hidden md:block" data-responsive-view="table">
        <ResponsiveTableContainer ariaLabel={ariaLabel}>
          <table className="w-full text-sm">
            <caption className="sr-only">{ariaLabel}</caption>
            <thead>
              <tr className="text-left text-xs text-[#6B5142] dark:text-[#D4C2AD] border-b border-[#E8DEC8] dark:border-[#3E2B21]">
                {columns.map((c) => (
                  <th key={c.key} scope="col" className={`px-3 py-2 font-semibold ${c.align === 'right' ? 'text-right' : ''}`}>
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={getKey(row, i)} className="border-b border-[#E8DEC8]/60 dark:border-[#3E2B21]/60">
                  {columns.map((c) => (
                    <td key={c.key} className={`px-3 py-2 ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}>
                      {c.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ResponsiveTableContainer>
      </div>
    </>
  );
}
