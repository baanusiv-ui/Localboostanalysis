import { useMemo, useState, type FormEvent } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest, type GrowthGoal, type WorkspaceData } from '../../lib/api';
import { StatusText } from '../StatusText';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  Plus,
  RefreshCw,
  Target,
  Trash2,
} from 'lucide-react';

const METRIC_META: Record<
  GrowthGoal['metricType'],
  { label: string; defaultUnit: string; helper: string }
> = {
  revenue_growth: {
    label: 'Revenue Growth',
    defaultUnit: '₹',
    helper: 'Net POS sales target across monthly or quarterly window',
  },
  customer_acquisition: {
    label: 'Customer Acquisition',
    defaultUnit: 'guests',
    helper: 'Unique diners served in target period',
  },
  customer_retention: {
    label: 'Customer Retention',
    defaultUnit: '%',
    helper: 'Retained guest cohort rate over period',
  },
  average_order_value: {
    label: 'Average Order Value (AOV)',
    defaultUnit: '₹',
    helper: 'Net revenue divided by completed order tickets',
  },
  order_volume: {
    label: 'Order Volume',
    defaultUnit: 'orders',
    helper: 'Total completed dine-in + takeaway POS bills',
  },
  repeat_customer_pct: {
    label: 'Repeat Customer %',
    defaultUnit: '%',
    helper: 'Share of returning diners out of unique guests',
  },
  review_growth: {
    label: 'Review Growth',
    defaultUnit: 'reviews',
    helper: 'Total verified customer reviews collected',
  },
};

function computeGoalPct(goal: GrowthGoal): number {
  const target = Number(goal.targetValue || 0);
  const base = Number(goal.baselineValue || 0);
  const current = Number(goal.currentValue || 0);
  if (target <= 0) return 0;
  if (current >= target) return 100;
  const span = target - base;
  const raw = span > 0 ? ((current - base) / span) * 100 : (current / target) * 100;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function GrowthGoalsView({
  workspace,
  onRefresh,
  onNavigate,
}: {
  workspace: WorkspaceData;
  onRefresh: () => Promise<void>;
  onNavigate: (moduleId: string) => void;
}) {
  const { restaurant } = workspace;
  const goals = workspace.growthGoals || [];

  const [horizonFilter, setHorizonFilter] = useState<'all' | 'monthly' | 'quarterly'>('all');
  const [reconciling, setReconciling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [convertingId, setConvertingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create Goal Form
  const [metricType, setMetricType] = useState<GrowthGoal['metricType']>('revenue_growth');
  const [title, setTitle] = useState('');
  const [horizon, setHorizon] = useState<'monthly' | 'quarterly'>('monthly');
  const [periodLabel, setPeriodLabel] = useState('2026-12');
  const [baselineValue, setBaselineValue] = useState('0');
  const [targetValue, setTargetValue] = useState('350000');
  const [currentValue, setCurrentValue] = useState('0');
  const [unit, setUnit] = useState('₹');
  const [deadline, setDeadline] = useState('2026-12-31');

  const filteredGoals = useMemo(() => {
    return goals.filter((g) => (horizonFilter === 'all' ? true : g.horizon === horizonFilter));
  }, [goals, horizonFilter]);

  const summary = useMemo(() => {
    const total = filteredGoals.length;
    const achievedOrTrack = filteredGoals.filter(
      (g) => g.status === 'achieved' || g.status === 'on_track'
    ).length;
    const needsAction = filteredGoals.filter(
      (g) => g.status === 'at_risk' || g.status === 'off_track'
    ).length;
    const avgPct =
      total > 0
        ? Math.round(filteredGoals.reduce((acc, g) => acc + computeGoalPct(g), 0) / total)
        : 0;
    return { total, achievedOrTrack, needsAction, avgPct };
  }, [filteredGoals]);

  const chartData = useMemo(
    () =>
      filteredGoals.map((g) => ({
        name: METRIC_META[g.metricType]?.label.split(' ')[0] || g.title.slice(0, 14),
        fullTitle: g.title,
        progressPct: computeGoalPct(g),
        current: g.currentValue,
        target: g.targetValue,
        unit: g.unit,
      })),
    [filteredGoals]
  );

  const handleSelectMetricType = (next: GrowthGoal['metricType']) => {
    setMetricType(next);
    setUnit(METRIC_META[next].defaultUnit);
  };

  const handleCreateGoal = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/growth-goals`, {
        method: 'POST',
        body: JSON.stringify({
          metricType,
          title: title.trim(),
          horizon,
          periodLabel: periodLabel.trim(),
          baselineValue: Number(baselineValue) || 0,
          targetValue: Number(targetValue) || 0,
          currentValue: Number(currentValue) || 0,
          unit: unit.trim() || METRIC_META[metricType].defaultUnit,
          deadline,
        }),
      });
      setTitle('');
      await onRefresh();
      setNotice('Growth target created with automated corrective action guidance.');
    } catch (err: any) {
      setError(err?.message || 'Failed to create growth goal.');
    } finally {
      setSaving(false);
    }
  };

  const handleReconcile = async () => {
    setReconciling(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ reconciled: boolean; updatedCount: number }>(
        `/api/v1/restaurants/${restaurant.id}/growth-goals/reconcile`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
      await onRefresh();
      setNotice(
        `Reconciled ${res.updatedCount} KPI goal(s) against verified POS sales summaries and customer review records.`
      );
    } catch (err: any) {
      setError(err?.message || 'Reconciliation failed.');
    } finally {
      setReconciling(false);
    }
  };

  const handleUpdateGoalValues = async (
    goalId: number,
    payload: { currentValue?: number; targetValue?: number }
  ) => {
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/growth-goals/${goalId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to update goal.');
    }
  };

  const handleDeleteGoal = async (goalId: number) => {
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/growth-goals/${goalId}`, {
        method: 'DELETE',
      });
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete goal.');
    }
  };

  const handleConvertCorrectiveAction = async (goal: GrowthGoal) => {
    setConvertingId(goal.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/launch-tasks`, {
        method: 'POST',
        body: JSON.stringify({
          title: `[${goal.title}] ${goal.correctiveAction}`.slice(0, 235),
          phase: 'post_launch',
          category: 'Goal Corrective Action',
          ownerName: 'Owner',
          priority: goal.status === 'off_track' ? 'high' : 'medium',
          dueDate: goal.deadline || new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
          isDailyTask: false,
          sourceModule: 'growth_goals',
          notes: `Target: ${goal.targetValue} ${goal.unit} | Current: ${goal.currentValue} ${goal.unit}`,
        }),
      });
      await onRefresh();
      setNotice(`Converted corrective action for "${goal.title}" into an actionable task in Launch Planner.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to convert corrective action to task.');
    } finally {
      setConvertingId(null);
    }
  };

  const handleDownloadReport = () => {
    const rows: string[][] = [
      [
        'KPI Category',
        'Goal Title',
        'Horizon',
        'Period',
        'Baseline',
        'Current',
        'Target',
        'Unit',
        'Progress %',
        'Status',
        'Deadline',
        'Corrective Action Recommendation',
      ],
      ...filteredGoals.map((g) => [
        METRIC_META[g.metricType]?.label || g.metricType,
        g.title,
        g.horizon,
        g.periodLabel,
        String(g.baselineValue),
        String(g.currentValue),
        String(g.targetValue),
        g.unit,
        `${computeGoalPct(g)}%`,
        g.status,
        g.deadline || '',
        g.correctiveAction || '',
      ]),
    ];
    const csv = rows
      .map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `localboost-growth-goals-report-${restaurant.id}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Growth Goals</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Monthly and quarterly targets across revenue, acquisition, retention, AOV, order volume, repeat diners, and review growth.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleReconcile}
            disabled={reconciling}
            className="px-3.5 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
            <span>{reconciling ? 'Reconciling...' : 'Reconcile with POS & Reviews'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadReport}
            className="px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Achievement Report (CSV)</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-lg flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('launch')}
            className="text-xs font-semibold text-emerald-900 underline cursor-pointer whitespace-nowrap"
          >
            Open Launch Tasks
          </button>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <p className="text-xs text-slate-500">Tracked Targets</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {summary.total}
          </p>
          <p className="text-xs text-slate-500">Monthly &amp; quarterly KPI commitments</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <p className="text-xs text-slate-500">Average Goal Achievement</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {summary.avgPct}%
          </p>
          <p className="text-xs text-slate-500">Weighted across active horizon</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <p className="text-xs text-slate-500">Achieved / On Track</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-emerald-700">
            {summary.achievedOrTrack}
          </p>
          <p className="text-xs text-slate-500">Meeting or exceeding trajectory</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <p className="text-xs text-slate-500">At Risk / Off Track</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-amber-700">
            {summary.needsAction}
          </p>
          <p className="text-xs text-slate-500">Corrective actions ready below</p>
        </div>
      </div>

      {/* Horizon Filter + Progress Bar Chart */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Goal Progress &amp; Achievement Report
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Completion percentage per KPI target based on verified baseline-to-target span.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {(['all', 'monthly', 'quarterly'] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizonFilter(h)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                  horizonFilter === h
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                }`}
              >
                {h === 'all' ? 'All Horizons' : h}
              </button>
            ))}
          </div>
        </div>

        {chartData.length === 0 ? (
          <div className="h-44 flex items-center justify-center text-xs text-slate-500">
            No goals configured for this horizon. Add a monthly or quarterly target below.
          </div>
        ) : (
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip
                  formatter={(val: any, _name: any, item: any) => [
                    `${val}% (${item.payload.current} / ${item.payload.target} ${item.payload.unit})`,
                    item.payload.fullTitle,
                  ]}
                />
                <Bar dataKey="progressPct" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Add New Goal Form */}
      <form
        onSubmit={handleCreateGoal}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
      >
        <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
          <Plus className="w-4 h-4 text-slate-700" />
          <span>Set Monthly or Quarterly Growth Target</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">KPI Metric *</label>
            <select
              value={metricType}
              onChange={(e) => handleSelectMetricType(e.target.value as GrowthGoal['metricType'])}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              {(Object.keys(METRIC_META) as Array<GrowthGoal['metricType']>).map((key) => (
                <option key={key} value={key}>
                  {METRIC_META[key].label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-400 mt-1">{METRIC_META[metricType].helper}</p>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Target Title *</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={`e.g. Q1 ${METRIC_META[metricType].label} Milestone`}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Horizon</label>
            <select
              value={horizon}
              onChange={(e) => setHorizon(e.target.value as 'monthly' | 'quarterly')}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Period Label</label>
            <input
              type="text"
              value={periodLabel}
              onChange={(e) => setPeriodLabel(e.target.value)}
              placeholder="2026-12 or 2027-Q1"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Baseline ({unit})
            </label>
            <input
              type="number"
              step="any"
              value={baselineValue}
              onChange={(e) => setBaselineValue(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Current ({unit})
            </label>
            <input
              type="number"
              step="any"
              value={currentValue}
              onChange={(e) => setCurrentValue(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Target ({unit}) *
            </label>
            <input
              type="number"
              step="any"
              required
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-3">
            <label className="text-xs font-medium text-slate-700">Target Deadline:</label>
            <input
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Target className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving Target...' : 'Create Growth Target'}</span>
          </button>
        </div>
      </form>

      {/* Goals Table & Corrective Actions */}
      <div className="space-y-3">
        {filteredGoals.map((goal) => {
          const pct = computeGoalPct(goal);
          return (
            <div
              key={goal.id}
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs text-slate-500">
                    {METRIC_META[goal.metricType]?.label || goal.metricType} ·{' '}
                    <span className="capitalize">{goal.horizon}</span> ({goal.periodLabel}) · Due{' '}
                    <span className="font-mono">{goal.deadline || 'Open'}</span>
                  </div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    {goal.title}
                  </h3>
                </div>

                <div className="flex items-center gap-3">
                  <StatusText
                    status={
                      goal.status === 'achieved' || goal.status === 'on_track'
                        ? 'pass'
                        : goal.status === 'at_risk'
                          ? 'warning'
                          : 'fail'
                    }
                    customLabel={`${goal.status.replace(/_/g, ' ')} · ${pct}%`}
                  />
                  <button
                    type="button"
                    onClick={() => handleDeleteGoal(goal.id)}
                    className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                    title="Delete goal"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="h-2 bg-slate-100 rounded overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    goal.status === 'achieved' || goal.status === 'on_track'
                      ? 'bg-emerald-600'
                      : goal.status === 'at_risk'
                        ? 'bg-amber-500'
                        : 'bg-red-600'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1 text-xs">
                <div>
                  <span className="text-slate-500">Baseline: </span>
                  <span className="font-mono tabular-nums font-medium text-slate-800">
                    {goal.baselineValue} {goal.unit}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-slate-500">Current ({goal.unit}):</span>
                  <input
                    type="number"
                    step="any"
                    defaultValue={goal.currentValue}
                    onBlur={(e) => {
                      const val = Number(e.target.value) || 0;
                      if (val !== goal.currentValue) {
                        handleUpdateGoalValues(goal.id, { currentValue: val });
                      }
                    }}
                    className="w-28 px-2 py-1 text-xs font-mono tabular-nums border border-slate-300 rounded"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-slate-500">Target ({goal.unit}):</span>
                  <input
                    type="number"
                    step="any"
                    defaultValue={goal.targetValue}
                    onBlur={(e) => {
                      const val = Number(e.target.value) || 0;
                      if (val !== goal.targetValue) {
                        handleUpdateGoalValues(goal.id, { targetValue: val });
                      }
                    }}
                    className="w-28 px-2 py-1 text-xs font-mono tabular-nums border border-slate-300 rounded"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-700 max-w-3xl">
                  <strong className="text-slate-900">Corrective Action Recommendation:</strong>{' '}
                  {goal.correctiveAction}
                </p>
                <button
                  type="button"
                  disabled={convertingId === goal.id}
                  onClick={() => handleConvertCorrectiveAction(goal)}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-md inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <span>
                    {convertingId === goal.id ? 'Creating Task...' : 'Convert to Action Task'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
