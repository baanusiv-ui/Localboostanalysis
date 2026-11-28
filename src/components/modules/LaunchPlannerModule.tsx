import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  apiRequest,
  type LaunchActivity,
  type LaunchBudgetItem,
  type LaunchTask,
  type WorkspaceData,
} from '../../lib/api';
import { StatusText } from '../StatusText';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  IndianRupee,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

const PHASE_LABELS: Record<LaunchTask['phase'], string> = {
  pre_launch: 'Pre-Launch',
  soft_launch: 'Soft Launch',
  grand_opening: 'Grand Opening',
  post_launch: 'Post-Launch',
};

function daysUntilDate(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((parsed.getTime() - todayMidnight.getTime()) / 86400000);
}

export function LaunchPlannerView({
  workspace,
  userRole,
  onRefresh,
}: {
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
}) {
  const { restaurant } = workspace;
  const launchPlan = workspace.launchPlan || null;
  const launchTasks = workspace.launchTasks || [];
  const launchActivities = workspace.launchActivities || [];
  const launchBudgetItems = workspace.launchBudgetItems || [];
  const readinessScore = workspace.launchReadinessScore ?? 0;

  const [activeTab, setActiveTab] = useState<'overview' | 'tasks' | 'calendar' | 'budget'>('overview');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Launch Plan form state
  const [openingDate, setOpeningDate] = useState(launchPlan?.openingDate || '2026-12-27');
  const [softLaunchDate, setSoftLaunchDate] = useState(launchPlan?.softLaunchDate || '2026-12-20');
  const [grandOpeningDate, setGrandOpeningDate] = useState(launchPlan?.grandOpeningDate || '2026-12-27');
  const [totalBudget, setTotalBudget] = useState(String(launchPlan?.totalBudget ?? 450000));
  const [targetDailyCovers, setTargetDailyCovers] = useState(String(launchPlan?.targetDailyCovers ?? 140));
  const [targetLaunchRevenue, setTargetLaunchRevenue] = useState(String(launchPlan?.targetLaunchRevenue ?? 320000));
  const [postLaunchActualRevenue, setPostLaunchActualRevenue] = useState(
    launchPlan?.postLaunchActualRevenue !== null && launchPlan?.postLaunchActualRevenue !== undefined
      ? String(launchPlan.postLaunchActualRevenue)
      : ''
  );
  const [postLaunchActualCovers, setPostLaunchActualCovers] = useState(
    launchPlan?.postLaunchActualCovers !== null && launchPlan?.postLaunchActualCovers !== undefined
      ? String(launchPlan.postLaunchActualCovers)
      : ''
  );
  const [postLaunchAvgRating, setPostLaunchAvgRating] = useState(
    launchPlan?.postLaunchAvgRating !== null && launchPlan?.postLaunchAvgRating !== undefined
      ? String(launchPlan.postLaunchAvgRating)
      : ''
  );
  const [postLaunchNotes, setPostLaunchNotes] = useState(launchPlan?.postLaunchNotes || '');

  useEffect(() => {
    if (!launchPlan) return;
    setOpeningDate(launchPlan.openingDate || '');
    setSoftLaunchDate(launchPlan.softLaunchDate || '');
    setGrandOpeningDate(launchPlan.grandOpeningDate || '');
    setTotalBudget(String(launchPlan.totalBudget ?? 0));
    setTargetDailyCovers(String(launchPlan.targetDailyCovers ?? 0));
    setTargetLaunchRevenue(String(launchPlan.targetLaunchRevenue ?? 0));
    setPostLaunchActualRevenue(
      launchPlan.postLaunchActualRevenue !== null && launchPlan.postLaunchActualRevenue !== undefined
        ? String(launchPlan.postLaunchActualRevenue)
        : ''
    );
    setPostLaunchActualCovers(
      launchPlan.postLaunchActualCovers !== null && launchPlan.postLaunchActualCovers !== undefined
        ? String(launchPlan.postLaunchActualCovers)
        : ''
    );
    setPostLaunchAvgRating(
      launchPlan.postLaunchAvgRating !== null && launchPlan.postLaunchAvgRating !== undefined
        ? String(launchPlan.postLaunchAvgRating)
        : ''
    );
    setPostLaunchNotes(launchPlan.postLaunchNotes || '');
  }, [launchPlan?.id, launchPlan?.updatedAt]);

  // Task filter & creation state
  const [phaseFilter, setPhaseFilter] = useState<'all' | LaunchTask['phase']>('all');
  const [dailyOnly, setDailyOnly] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPhase, setTaskPhase] = useState<LaunchTask['phase']>('pre_launch');
  const [taskCategory, setTaskCategory] = useState('Operations');
  const [taskOwner, setTaskOwner] = useState('Owner');
  const [taskPriority, setTaskPriority] = useState<LaunchTask['priority']>('high');
  const [taskDueDate, setTaskDueDate] = useState(() => new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));
  const [taskReminderAt, setTaskReminderAt] = useState('');
  const [taskIsDaily, setTaskIsDaily] = useState(false);
  const [taskNotes, setTaskNotes] = useState('');

  // Marketing Activity state
  const [actTitle, setActTitle] = useState('');
  const [actChannel, setActChannel] = useState('Local Neighbourhood Outreach');
  const [actDate, setActDate] = useState(grandOpeningDate || '2026-12-27');
  const [actPhase, setActPhase] = useState<LaunchActivity['phase']>('grand_opening');
  const [actEstCost, setActEstCost] = useState('15000');
  const [actNotes, setActNotes] = useState('');
  const [actRequiresApproval, setActRequiresApproval] = useState(true);

  // Budget Item state
  const [budCategory, setBudCategory] = useState('Kitchen & Equipment');
  const [budItemName, setBudItemName] = useState('');
  const [budPlanned, setBudPlanned] = useState('');
  const [budActual, setBudActual] = useState('0');
  const [budVendor, setBudVendor] = useState('');
  const [budPaymentStatus, setBudPaymentStatus] = useState<LaunchBudgetItem['paymentStatus']>('planned');
  const [budDueDate, setBudDueDate] = useState('');

  const taskStats = useMemo(() => {
    const total = launchTasks.length;
    const completed = launchTasks.filter((t) => t.status === 'completed').length;
    const inProgress = launchTasks.filter((t) => t.status === 'in_progress').length;
    const blocked = launchTasks.filter((t) => t.status === 'blocked').length;
    const dailyCount = launchTasks.filter((t) => t.isDailyTask).length;
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

    const dueAlerts = launchTasks.filter((t) => {
      if (t.status === 'completed') return false;
      const diff = daysUntilDate(t.dueDate);
      return diff !== null && diff <= 2;
    });

    const phaseBreakdown = (['pre_launch', 'soft_launch', 'grand_opening', 'post_launch'] as const).map(
      (phase) => {
        const subset = launchTasks.filter((t) => t.phase === phase);
        const done = subset.filter((t) => t.status === 'completed').length;
        return {
          phase,
          label: PHASE_LABELS[phase],
          total: subset.length,
          done,
          pct: subset.length > 0 ? Math.round((done / subset.length) * 100) : 0,
        };
      }
    );

    return { total, completed, inProgress, blocked, dailyCount, pct, dueAlerts, phaseBreakdown };
  }, [launchTasks]);

  const budgetStats = useMemo(() => {
    const ceiling = Number(launchPlan?.totalBudget ?? (Number(totalBudget) || 0));
    const plannedSum = launchBudgetItems.reduce((acc, b) => acc + Number(b.plannedAmount || 0), 0);
    const actualSum = launchBudgetItems.reduce((acc, b) => acc + Number(b.actualAmount || 0), 0);
    const paidSum = launchBudgetItems
      .filter((b) => b.paymentStatus === 'paid')
      .reduce((acc, b) => acc + Number(b.actualAmount || 0), 0);
    const remaining = ceiling - actualSum;
    return { ceiling, plannedSum, actualSum, paidSum, remaining };
  }, [launchBudgetItems, launchPlan?.totalBudget, totalBudget]);

  const filteredTasks = useMemo(() => {
    return launchTasks.filter((t) => {
      if (phaseFilter !== 'all' && t.phase !== phaseFilter) return false;
      if (dailyOnly && !t.isDailyTask) return false;
      return true;
    });
  }, [launchTasks, phaseFilter, dailyOnly]);

  const handleSavePlan = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/launch-plan`, {
        method: 'PUT',
        body: JSON.stringify({
          openingDate,
          softLaunchDate,
          grandOpeningDate,
          totalBudget: Number(totalBudget) || 0,
          targetDailyCovers: Number(targetDailyCovers) || 0,
          targetLaunchRevenue: Number(targetLaunchRevenue) || 0,
          postLaunchActualRevenue: postLaunchActualRevenue === '' ? null : Number(postLaunchActualRevenue),
          postLaunchActualCovers: postLaunchActualCovers === '' ? null : Number(postLaunchActualCovers),
          postLaunchAvgRating: postLaunchAvgRating === '' ? null : Number(postLaunchAvgRating),
          postLaunchNotes,
        }),
      });
      await onRefresh();
      setNotice('Launch milestones, budget ceiling, and post-launch performance metrics saved.');
    } catch (err: any) {
      setError(err?.message || 'Failed to save launch plan.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateTask = async (e: FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/launch-tasks`, {
        method: 'POST',
        body: JSON.stringify({
          title: taskTitle.trim(),
          phase: taskPhase,
          category: taskCategory,
          ownerName: taskOwner,
          priority: taskPriority,
          dueDate: taskDueDate,
          reminderAt: taskReminderAt || null,
          isDailyTask: taskIsDaily,
          notes: taskNotes,
        }),
      });
      setTaskTitle('');
      setTaskNotes('');
      setTaskReminderAt('');
      await onRefresh();
      setNotice('Task added to Launch Planner.');
    } catch (err: any) {
      setError(err?.message || 'Failed to add launch task.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateTaskStatus = async (taskId: number, status: LaunchTask['status']) => {
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/launch-tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to update task status.');
    }
  };

  const handleDeleteTask = async (taskId: number) => {
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/launch-tasks/${taskId}`, {
        method: 'DELETE',
      });
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to remove task.');
    }
  };

  const handleCreateActivity = async (e: FormEvent) => {
    e.preventDefault();
    if (!actTitle.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/launch-activities`, {
        method: 'POST',
        body: JSON.stringify({
          title: actTitle.trim(),
          channel: actChannel,
          activityDate: actDate,
          phase: actPhase,
          estimatedCost: Number(actEstCost) || 0,
          actualCost: 0,
          notes: actNotes,
          requiresOwnerApproval: actRequiresApproval,
        }),
      });
      setActTitle('');
      setActNotes('');
      await onRefresh();
      setNotice('Marketing calendar activity scheduled.');
    } catch (err: any) {
      setError(err?.message || 'Failed to schedule marketing activity.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateActivity = async (
    activityId: number,
    payload: Partial<Pick<LaunchActivity, 'status' | 'actualCost'>>
  ) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/launch-activities/${activityId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await onRefresh();
      if (payload.status === 'approved') {
        setNotice('Owner approval recorded for marketing activity.');
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to update marketing activity.');
    }
  };

  const handleDeleteActivity = async (activityId: number) => {
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/launch-activities/${activityId}`, {
        method: 'DELETE',
      });
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete marketing activity.');
    }
  };

  const handleCreateBudgetItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!budItemName.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/launch-budget`, {
        method: 'POST',
        body: JSON.stringify({
          category: budCategory,
          itemName: budItemName.trim(),
          plannedAmount: Number(budPlanned) || 0,
          actualAmount: Number(budActual) || 0,
          vendor: budVendor.trim(),
          paymentStatus: budPaymentStatus,
          dueDate: budDueDate,
        }),
      });
      setBudItemName('');
      setBudPlanned('');
      setBudActual('0');
      setBudVendor('');
      await onRefresh();
      setNotice('Launch budget line item recorded.');
    } catch (err: any) {
      setError(err?.message || 'Failed to add budget item.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateBudgetItem = async (
    itemId: number,
    payload: Partial<Pick<LaunchBudgetItem, 'actualAmount' | 'paymentStatus'>>
  ) => {
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/launch-budget/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to update budget item.');
    }
  };

  const handleDeleteBudgetItem = async (itemId: number) => {
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/launch-budget/${itemId}`, {
        method: 'DELETE',
      });
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete budget item.');
    }
  };

  const handleExportLaunchCsv = () => {
    const rows: string[][] = [
      ['Section', 'Phase / Category', 'Title / Item', 'Status', 'Target / Planned', 'Actual', 'Due / Date'],
      [
        'Milestone',
        'Opening Schedule',
        `Soft: ${softLaunchDate} | Grand: ${grandOpeningDate} | Opening: ${openingDate}`,
        `Readiness ${readinessScore}/100`,
        String(totalBudget),
        String(budgetStats.actualSum),
        openingDate,
      ],
      ...launchTasks.map((t) => [
        t.isDailyTask ? 'Daily Task' : 'Checklist',
        PHASE_LABELS[t.phase],
        t.title,
        t.status,
        t.priority,
        t.ownerName || '',
        t.dueDate || '',
      ]),
      ...launchActivities.map((a) => [
        'Marketing Calendar',
        a.channel || '',
        a.title,
        a.status,
        String(a.estimatedCost ?? 0),
        String(a.actualCost ?? 0),
        a.activityDate || '',
      ]),
      ...launchBudgetItems.map((b) => [
        'Budget Line',
        b.category || '',
        b.itemName,
        b.paymentStatus,
        String(b.plannedAmount ?? 0),
        String(b.actualAmount ?? 0),
        b.dueDate || '',
      ]),
    ];

    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `localboost-launch-plan-${restaurant.id}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const softDays = daysUntilDate(softLaunchDate);
  const grandDays = daysUntilDate(grandOpeningDate);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Launch Planner</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Pre-launch checklist, soft launch &amp; grand opening milestones, daily operations, marketing calendar, budget discipline, and post-launch tracking for {restaurant.name}.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportLaunchCsv}
          className="px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Launch Plan (CSV)</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
          <p className="text-xs text-slate-500">Launch Readiness Score</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {readinessScore}
            <span className="text-sm font-normal text-slate-400"> / 100</span>
          </p>
          <p className="text-xs text-slate-600">
            {readinessScore >= 80
              ? 'Ready for launch execution'
              : readinessScore >= 55
                ? 'Moderate readiness · clear open blockers'
                : 'Action required on pre-launch checklist'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
          <p className="text-xs text-slate-500">Soft Launch &amp; Grand Opening</p>
          <p className="text-sm font-semibold font-mono tabular-nums text-slate-900">
            Soft: {softLaunchDate || 'Unset'}
          </p>
          <p className="text-xs text-slate-600 font-mono tabular-nums">
            Grand: {grandOpeningDate || 'Unset'}
            {grandDays !== null
              ? ` · ${grandDays >= 0 ? `T-${grandDays}d` : `${Math.abs(grandDays)}d post-opening`}`
              : ''}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
          <p className="text-xs text-slate-500">Checklist &amp; Daily Tasks</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {taskStats.completed}/{taskStats.total}
            <span className="text-sm font-normal text-slate-400"> ({taskStats.pct}%)</span>
          </p>
          <p className="text-xs text-slate-600">
            {taskStats.dailyCount} daily ops · {taskStats.dueAlerts.length} urgent/overdue
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
          <p className="text-xs text-slate-500">Launch Budget Tracking</p>
          <p className="text-lg font-semibold font-mono tabular-nums text-slate-900">
            ₹{budgetStats.actualSum.toLocaleString('en-IN')}
            <span className="text-xs font-normal text-slate-400">
              {' '}
              / ₹{budgetStats.ceiling.toLocaleString('en-IN')}
            </span>
          </p>
          <p
            className={`text-xs font-mono tabular-nums ${
              budgetStats.remaining < 0 ? 'text-red-700 font-medium' : 'text-slate-600'
            }`}
          >
            {budgetStats.remaining >= 0
              ? `₹${budgetStats.remaining.toLocaleString('en-IN')} remaining`
              : `₹${Math.abs(budgetStats.remaining).toLocaleString('en-IN')} over ceiling`}
          </p>
        </div>
      </div>

      {/* Deadline & Reminder Banner */}
      {taskStats.dueAlerts.length > 0 && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950 space-y-0.5">
              <p className="font-semibold">
                {taskStats.dueAlerts.length} Task Deadline / Reminder Alert
                {taskStats.dueAlerts.length === 1 ? '' : 's'} Within 48 Hours
              </p>
              <p className="text-amber-900">
                {taskStats.dueAlerts
                  .slice(0, 3)
                  .map((t) => `${t.title} (Due ${t.dueDate})`)
                  .join(' · ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('tasks')}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-amber-300 text-amber-950 rounded-md hover:bg-amber-100 cursor-pointer"
          >
            Review Tasks
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="border-b border-slate-200 flex flex-wrap gap-6">
        {(
          [
            { id: 'overview', label: 'Milestones & Post-Launch Performance' },
            { id: 'tasks', label: `Checklist & Daily Tasks (${launchTasks.length})` },
            { id: 'calendar', label: `Marketing Calendar (${launchActivities.length})` },
            { id: 'budget', label: `Budget Ledger (${launchBudgetItems.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`pb-3 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW, DATES, PHASE PROGRESS & POST-LAUNCH PERFORMANCE */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleSavePlan}
            className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-6 space-y-5"
          >
            <div className="border-b border-slate-100 pb-3">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Opening Schedule, Targets &amp; Post-Launch Performance
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure official restaurant opening dates, launch budget ceiling, and verified post-launch actuals.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Soft Launch Date *
                </label>
                <input
                  type="date"
                  required
                  value={softLaunchDate}
                  onChange={(e) => setSoftLaunchDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
                {softDays !== null && (
                  <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                    {softDays >= 0 ? `${softDays} days remaining` : `${Math.abs(softDays)} days ago`}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Grand Opening Date *
                </label>
                <input
                  type="date"
                  required
                  value={grandOpeningDate}
                  onChange={(e) => setGrandOpeningDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Official Restaurant Opening *
                </label>
                <input
                  type="date"
                  required
                  value={openingDate}
                  onChange={(e) => setOpeningDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Total Launch Budget (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={totalBudget}
                  onChange={(e) => setTotalBudget(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Target Daily Covers
                </label>
                <input
                  type="number"
                  min={0}
                  value={targetDailyCovers}
                  onChange={(e) => setTargetDailyCovers(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Target 30-Day Launch Revenue (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={targetLaunchRevenue}
                  onChange={(e) => setTargetLaunchRevenue(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Post-Launch Performance Tracking
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Actual Launch Revenue (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    placeholder="Record post-opening"
                    value={postLaunchActualRevenue}
                    onChange={(e) => setPostLaunchActualRevenue(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Actual Avg Daily Covers
                  </label>
                  <input
                    type="number"
                    min={0}
                    placeholder="Record post-opening"
                    value={postLaunchActualCovers}
                    onChange={(e) => setPostLaunchActualCovers(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Post-Launch Guest Rating (1–5)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    step="0.1"
                    placeholder={workspace.metrics.avgRating ? String(workspace.metrics.avgRating) : '4.6'}
                    value={postLaunchAvgRating}
                    onChange={(e) => setPostLaunchAvgRating(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Post-Launch Operational Retrospective &amp; Notes
                </label>
                <textarea
                  rows={2}
                  value={postLaunchNotes}
                  onChange={(e) => setPostLaunchNotes(e.target.value)}
                  placeholder="Document soft-launch feedback, kitchen ticket times, and guest favourites..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-md cursor-pointer"
              >
                {saving ? 'Saving Launch Plan...' : 'Save Launch Plan & Post-Launch Metrics'}
              </button>
            </div>
          </form>

          {/* Phase Progress & Post-Launch Variance */}
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Phase Progress Breakdown
              </h2>
              <div className="space-y-3.5">
                {taskStats.phaseBreakdown.map((p) => (
                  <div key={p.phase} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800">{p.label}</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {p.done}/{p.total} ({p.pct}%)
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded overflow-hidden">
                      <div
                        className="h-full bg-slate-900 transition-all"
                        style={{ width: `${p.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Post-Launch Target vs Actual
              </h2>
              <div className="divide-y divide-slate-100 text-xs">
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-500">30-Day Launch Revenue</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {postLaunchActualRevenue
                      ? `₹${Number(postLaunchActualRevenue).toLocaleString('en-IN')} / ₹${Number(targetLaunchRevenue || 0).toLocaleString('en-IN')}`
                      : `Target ₹${Number(targetLaunchRevenue || 0).toLocaleString('en-IN')}`}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-500">Daily Covers</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {postLaunchActualCovers
                      ? `${postLaunchActualCovers} / ${targetDailyCovers} covers`
                      : `Target ${targetDailyCovers} covers/day`}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-500">Verified Guest Rating</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {postLaunchAvgRating || workspace.metrics.avgRating || 'Pending opening'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PRE-LAUNCH CHECKLIST & DAILY TASK MANAGEMENT */}
      {activeTab === 'tasks' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateTask}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-slate-700" />
              <span>Add Pre-Launch Checklist Item or Daily Operational Task</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Task Title *</label>
                <input
                  type="text"
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="e.g. Calibrate POS thermal receipt printers and kitchen KOT routing"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Launch Phase</label>
                <select
                  value={taskPhase}
                  onChange={(e) => setTaskPhase(e.target.value as LaunchTask['phase'])}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  <option value="pre_launch">Pre-Launch</option>
                  <option value="soft_launch">Soft Launch</option>
                  <option value="grand_opening">Grand Opening</option>
                  <option value="post_launch">Post-Launch</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <input
                  type="text"
                  value={taskCategory}
                  onChange={(e) => setTaskCategory(e.target.value)}
                  placeholder="Operations, Menu, Licensing..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Assignee</label>
                <input
                  type="text"
                  value={taskOwner}
                  onChange={(e) => setTaskOwner(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
                <select
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value as LaunchTask['priority'])}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  <option value="high">High Priority</option>
                  <option value="medium">Medium Priority</option>
                  <option value="low">Low Priority</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Deadline *</label>
                <input
                  type="date"
                  required
                  value={taskDueDate}
                  onChange={(e) => setTaskDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reminder Date (Optional)
                </label>
                <input
                  type="date"
                  value={taskReminderAt}
                  onChange={(e) => setTaskReminderAt(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={taskIsDaily}
                  onChange={(e) => setTaskIsDaily(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Recurring Daily Operational Task (opening/closing SOP)</span>
              </label>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer"
              >
                Add Task
              </button>
            </div>
          </form>

          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'pre_launch', 'soft_launch', 'grand_opening', 'post_launch'] as const).map(
                (p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPhaseFilter(p)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      phaseFilter === p
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {p === 'all' ? 'All Phases' : PHASE_LABELS[p]}
                  </button>
                )
              )}
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={dailyOnly}
                onChange={(e) => setDailyOnly(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Show Daily Tasks Only</span>
            </label>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {filteredTasks.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No tasks match the selected filter. Add a pre-launch or daily task above.
              </div>
            ) : (
              <ResponsiveTableContainer>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="py-2.5 px-4 font-medium">Task &amp; Source</th>
                      <th className="py-2.5 px-4 font-medium">Phase</th>
                      <th className="py-2.5 px-4 font-medium">Priority</th>
                      <th className="py-2.5 px-4 font-medium">Deadline &amp; Reminder</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredTasks.map((task) => {
                      const diff = daysUntilDate(task.dueDate);
                      const isOverdue = task.status !== 'completed' && diff !== null && diff < 0;
                      return (
                        <tr key={task.id}>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{task.title}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {task.category} · {task.ownerName}
                              {task.isDailyTask ? ' · Daily SOP' : ''}
                              {task.sourceModule && task.sourceModule !== 'launch_planner'
                                ? ` · From ${task.sourceModule.replace(/_/g, ' ')}`
                                : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                            {PHASE_LABELS[task.phase]}
                          </td>
                          <td className="py-3 px-4 capitalize whitespace-nowrap">
                            <span
                              className={
                                task.priority === 'high'
                                  ? 'font-semibold text-red-700'
                                  : task.priority === 'medium'
                                    ? 'text-amber-800'
                                    : 'text-slate-600'
                              }
                            >
                              {task.priority}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                            <div className={isOverdue ? 'text-red-700 font-semibold' : 'text-slate-800'}>
                              {task.dueDate}
                              {isOverdue ? ' (Overdue)' : ''}
                            </div>
                            {task.reminderAt && (
                              <div className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                <span>Remind {task.reminderAt}</span>
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <select
                              value={task.status}
                              onChange={(e) =>
                                handleUpdateTaskStatus(task.id, e.target.value as LaunchTask['status'])
                              }
                              className="px-2 py-1 text-xs bg-slate-50 border border-slate-300 rounded"
                            >
                              <option value="todo">To Do</option>
                              <option value="in_progress">In Progress</option>
                              <option value="completed">Completed</option>
                              <option value="blocked">Blocked</option>
                            </select>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleDeleteTask(task.id)}
                              className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                              title="Delete task"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </ResponsiveTableContainer>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MARKETING ACTIVITY CALENDAR */}
      {activeTab === 'calendar' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateActivity}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-slate-700" />
              <span>Schedule Launch Marketing Activity</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Activity Title *
                </label>
                <input
                  type="text"
                  required
                  value={actTitle}
                  onChange={(e) => setActTitle(e.target.value)}
                  placeholder="e.g. Valaiyappatti Soft-Launch Panakam Tasting Invite"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Channel</label>
                <input
                  type="text"
                  value={actChannel}
                  onChange={(e) => setActChannel(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Activity Date *
                </label>
                <input
                  type="date"
                  required
                  value={actDate}
                  onChange={(e) => setActDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Launch Phase</label>
                <select
                  value={actPhase}
                  onChange={(e) => setActPhase(e.target.value as LaunchActivity['phase'])}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  <option value="pre_launch">Pre-Launch</option>
                  <option value="soft_launch">Soft Launch</option>
                  <option value="grand_opening">Grand Opening</option>
                  <option value="post_launch">Post-Launch</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Estimated Spend (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={actEstCost}
                  onChange={(e) => setActEstCost(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={actNotes}
                  onChange={(e) => setActNotes(e.target.value)}
                  placeholder="Target neighbourhood audience, collateral details..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={actRequiresApproval}
                  onChange={(e) => setActRequiresApproval(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Require explicit Owner Approval before external execution</span>
              </label>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer"
              >
                Add to Marketing Calendar
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {launchActivities.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No marketing activities scheduled yet.
              </div>
            ) : (
              <ResponsiveTableContainer>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="py-2.5 px-4 font-medium">Date</th>
                      <th className="py-2.5 px-4 font-medium">Activity &amp; Channel</th>
                      <th className="py-2.5 px-4 font-medium">Phase</th>
                      <th className="py-2.5 px-4 font-medium">Est. / Actual Spend</th>
                      <th className="py-2.5 px-4 font-medium">Approval &amp; Status</th>
                      <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {launchActivities.map((act) => (
                      <tr key={act.id}>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {act.activityDate}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{act.title}</div>
                          <div className="text-[11px] text-slate-500">
                            {act.channel}
                            {act.notes ? ` · ${act.notes}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                          {PHASE_LABELS[act.phase]}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                          <div>Est: ₹{Number(act.estimatedCost || 0).toLocaleString('en-IN')}</div>
                          <div className="mt-1 flex items-center gap-1">
                            <span className="text-slate-400">Act: ₹</span>
                            <input
                              type="number"
                              min={0}
                              defaultValue={act.actualCost}
                              onBlur={(e) => {
                                const val = Number(e.target.value) || 0;
                                if (val !== act.actualCost) {
                                  handleUpdateActivity(act.id, { actualCost: val });
                                }
                              }}
                              className="w-20 px-1.5 py-0.5 text-xs font-mono border border-slate-200 rounded"
                            />
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap space-y-1">
                          <StatusText
                            status={
                              act.status === 'approved' || act.status === 'completed'
                                ? 'approved'
                                : act.status === 'in_progress'
                                  ? 'pending'
                                  : 'draft'
                            }
                            customLabel={act.status.replace(/_/g, ' ')}
                          />
                          {act.requiresOwnerApproval &&
                            act.status !== 'approved' &&
                            act.status !== 'completed' &&
                            userRole === 'owner' && (
                              <div>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateActivity(act.id, { status: 'approved' })}
                                  className="mt-1 px-2 py-1 text-[11px] font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <ShieldCheck className="w-3 h-3" />
                                  <span>Owner Approve</span>
                                </button>
                              </div>
                            )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                          {act.status !== 'completed' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateActivity(act.id, { status: 'completed' })}
                              className="px-2 py-1 text-[11px] font-medium border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                            >
                              Mark Done
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteActivity(act.id)}
                            className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer align-middle"
                            title="Delete activity"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTableContainer>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: LAUNCH BUDGET TRACKING */}
      {activeTab === 'budget' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateBudgetItem}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-slate-700" />
              <span>Add Launch Budget Line Item</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <input
                  type="text"
                  value={budCategory}
                  onChange={(e) => setBudCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Line Item *</label>
                <input
                  type="text"
                  required
                  value={budItemName}
                  onChange={(e) => setBudItemName(e.target.value)}
                  placeholder="e.g. Brass Traditional Serving Vessels & Signage"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Planned (₹) *</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={budPlanned}
                  onChange={(e) => setBudPlanned(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Actual (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={budActual}
                  onChange={(e) => setBudActual(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Status</label>
                <select
                  value={budPaymentStatus}
                  onChange={(e) =>
                    setBudPaymentStatus(e.target.value as LaunchBudgetItem['paymentStatus'])
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  <option value="planned">Planned</option>
                  <option value="committed">Committed</option>
                  <option value="paid">Paid</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Vendor</label>
                <input
                  type="text"
                  value={budVendor}
                  onChange={(e) => setBudVendor(e.target.value)}
                  placeholder="Supplier or contractor name"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
                <input
                  type="date"
                  value={budDueDate}
                  onChange={(e) => setBudDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div className="flex items-end justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer"
                >
                  Record Budget Item
                </button>
              </div>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs">
              <span className="font-medium text-slate-700">
                Planned Total: <strong className="font-mono">₹{budgetStats.plannedSum.toLocaleString('en-IN')}</strong>
              </span>
              <span className="font-medium text-slate-700">
                Actual Committed/Spent: <strong className="font-mono">₹{budgetStats.actualSum.toLocaleString('en-IN')}</strong> · Paid: <strong className="font-mono">₹{budgetStats.paidSum.toLocaleString('en-IN')}</strong>
              </span>
            </div>

            {launchBudgetItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No launch budget items recorded yet.
              </div>
            ) : (
              <ResponsiveTableContainer>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-white text-slate-500">
                      <th className="py-2.5 px-4 font-medium">Category &amp; Line Item</th>
                      <th className="py-2.5 px-4 font-medium">Vendor</th>
                      <th className="py-2.5 px-4 font-medium">Planned (₹)</th>
                      <th className="py-2.5 px-4 font-medium">Actual (₹)</th>
                      <th className="py-2.5 px-4 font-medium">Variance</th>
                      <th className="py-2.5 px-4 font-medium">Payment Status</th>
                      <th className="py-2.5 px-4 font-medium text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {launchBudgetItems.map((item) => {
                      const variance = Number(item.plannedAmount || 0) - Number(item.actualAmount || 0);
                      return (
                        <tr key={item.id}>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{item.itemName}</div>
                            <div className="text-[11px] text-slate-500">
                              {item.category}
                              {item.dueDate ? ` · Due ${item.dueDate}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-slate-600">{item.vendor || '—'}</td>
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-900">
                            ₹{Number(item.plannedAmount || 0).toLocaleString('en-IN')}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums">
                            <input
                              type="number"
                              min={0}
                              defaultValue={item.actualAmount}
                              onBlur={(e) => {
                                const nextVal = Number(e.target.value) || 0;
                                if (nextVal !== item.actualAmount) {
                                  handleUpdateBudgetItem(item.id, { actualAmount: nextVal });
                                }
                              }}
                              className="w-24 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                            />
                          </td>
                          <td
                            className={`py-3 px-4 font-mono tabular-nums whitespace-nowrap ${
                              variance < 0 ? 'text-red-700 font-semibold' : 'text-emerald-800'
                            }`}
                          >
                            {variance >= 0
                              ? `+₹${variance.toLocaleString('en-IN')}`
                              : `-₹${Math.abs(variance).toLocaleString('en-IN')}`}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <select
                              value={item.paymentStatus}
                              onChange={(e) =>
                                handleUpdateBudgetItem(item.id, {
                                  paymentStatus: e.target.value as LaunchBudgetItem['paymentStatus'],
                                })
                              }
                              className="px-2 py-1 text-xs bg-slate-50 border border-slate-300 rounded"
                            >
                              <option value="planned">Planned</option>
                              <option value="committed">Committed</option>
                              <option value="paid">Paid</option>
                            </select>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteBudgetItem(item.id)}
                              className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                              title="Delete budget line"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </ResponsiveTableContainer>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
