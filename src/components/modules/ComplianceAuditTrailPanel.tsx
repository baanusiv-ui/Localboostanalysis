import React, { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileJson,
  FileSpreadsheet,
  History,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { apiDownloadFile, apiRequest } from '../../lib/api';
import type {
  ComplianceAuditDomain,
  ComplianceAuditEntry,
} from '../../services/compliance-audit-service';
import type {
  AuditScheduleCadence,
  ComplianceAuditScheduleRecord,
  ComplianceDeadlineSummary,
  ComplianceManagerNotificationRecord,
  ManagerRecipient,
} from '../../services/compliance-deadline-monitor';
import {
  FACILITY_INSPECTION_TYPES,
  type FacilityInspectionRecord,
  type FacilityInspectionResult,
  type FacilityInspectionType,
} from '../../services/compliance-facilities-service';
import {
  Compliance30DayAlertBanner,
  ComplianceExpiryBadge,
} from './ComplianceWarningBadge';

interface ComplianceAuditTrailPanelProps {
  restaurantId: number;
  canManage: boolean;
}

interface AuditTrailResponse {
  entries: ComplianceAuditEntry[];
  summary: {
    totalEvents: number;
    regulatoryLicenceChanges: number;
    expiryDateChanges: number;
    facilityInspectionEvents: number;
  };
}

interface InspectionsResponse {
  inspections: FacilityInspectionRecord[];
}

interface ComplianceAlertsResponse {
  summary: ComplianceDeadlineSummary;
  schedule: ComplianceAuditScheduleRecord;
  alerts: ComplianceManagerNotificationRecord[];
  unreadAlertCount: number;
  recipients: ManagerRecipient[];
  autoTriggeredRun?: boolean;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function nextSixMonthsIsoDate(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 6);
  return d.toISOString().slice(0, 10);
}

function daysUntilDate(isoDate?: string): number | null {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return null;
  const refMs = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  const dueMs = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(refMs) || Number.isNaN(dueMs)) return null;
  return Math.round((dueMs - refMs) / (1000 * 60 * 60 * 24));
}

function formatAuditTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function domainLabel(domain: ComplianceAuditDomain): string {
  if (domain === 'expiry_date') return 'Expiry Date';
  if (domain === 'facility_inspection') return 'Facility Inspection';
  return 'Regulatory Licence';
}

function domainBadgeClass(domain: ComplianceAuditDomain): string {
  if (domain === 'expiry_date') {
    return 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300 dark:border-amber-800';
  }
  if (domain === 'facility_inspection') {
    return 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300 border-sky-300 dark:border-sky-800';
  }
  return 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800';
}

function inspectionResultClass(result: FacilityInspectionResult): string {
  if (result === 'PASS') return 'text-emerald-700 dark:text-emerald-400';
  if (result === 'PASS_WITH_OBSERVATIONS') return 'text-amber-700 dark:text-amber-400';
  if (result === 'ACTION_REQUIRED') return 'text-orange-700 dark:text-orange-400';
  return 'text-red-600 dark:text-red-400';
}

export function ComplianceAuditTrailPanel({
  restaurantId,
  canManage,
}: ComplianceAuditTrailPanelProps) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [runningAuditCheck, setRunningAuditCheck] = useState(false);
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [auditData, setAuditData] = useState<AuditTrailResponse | null>(null);
  const [inspections, setInspections] = useState<FacilityInspectionRecord[]>([]);
  const [alertsData, setAlertsData] = useState<ComplianceAlertsResponse | null>(null);

  // Recurring audit schedule editor state
  const [schedEnabled, setSchedEnabled] = useState(true);
  const [schedCadence, setSchedCadence] = useState<AuditScheduleCadence>('DAILY');
  const [schedLeadDays, setSchedLeadDays] = useState('30');

  // Filters
  const [domainFilter, setDomainFilter] = useState<ComplianceAuditDomain | 'all'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // New Facility Inspection form state
  const [showAddInspection, setShowAddInspection] = useState(false);
  const [inspType, setInspType] = useState<FacilityInspectionType>('FSSAI_HYGIENE');
  const [inspTitle, setInspTitle] = useState('Quarterly FSSAI Hygiene & Kitchen Audit');
  const [inspInspector, setInspInspector] = useState('');
  const [inspAuthority, setInspAuthority] = useState<string>(
    FACILITY_INSPECTION_TYPES[0].defaultAuthority
  );
  const [inspDate, setInspDate] = useState<string>(todayIsoDate);
  const [inspNextDue, setInspNextDue] = useState<string>(nextSixMonthsIsoDate);
  const [inspScore, setInspScore] = useState('92');
  const [inspResult, setInspResult] = useState<FacilityInspectionResult>('PASS');
  const [inspFindings, setInspFindings] = useState('');
  const [inspAction, setInspAction] = useState('');

  // Inline inspection update state
  const [editingInspectionId, setEditingInspectionId] = useState<string | null>(null);
  const [editInspResult, setEditInspResult] = useState<FacilityInspectionResult>('PASS');
  const [editInspNextDue, setEditInspNextDue] = useState('');
  const [editInspAction, setEditInspAction] = useState('');

  const buildFilterQuery = useCallback(() => {
    const params = new URLSearchParams();
    if (domainFilter !== 'all') params.set('domain', domainFilter);
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);
    if (searchQuery.trim()) params.set('search', searchQuery.trim());
    return params.toString();
  }, [domainFilter, fromDate, toDate, searchQuery]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildFilterQuery();
      const [auditRes, inspRes, alertsRes] = await Promise.all([
        apiRequest<AuditTrailResponse>(
          `/api/v1/restaurants/${restaurantId}/facilities/audit-trail${qs ? `?${qs}` : ''}`
        ),
        apiRequest<InspectionsResponse>(
          `/api/v1/restaurants/${restaurantId}/facilities/inspections`
        ),
        apiRequest<ComplianceAlertsResponse>(
          `/api/v1/restaurants/${restaurantId}/facilities/compliance-alerts`
        ).catch(() => null),
      ]);
      setAuditData(auditRes);
      setInspections(inspRes.inspections || []);
      if (alertsRes) {
        setAlertsData(alertsRes);
        setSchedEnabled(alertsRes.schedule.enabled);
        setSchedCadence(alertsRes.schedule.cadence);
        setSchedLeadDays(String(alertsRes.schedule.leadWindowDays));
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load compliance audit trail.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, buildFilterQuery]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ schedule: ComplianceAuditScheduleRecord }>(
        `/api/v1/restaurants/${restaurantId}/facilities/audit-schedule`,
        {
          method: 'PUT',
          body: JSON.stringify({
            enabled: schedEnabled,
            cadence: schedCadence,
            leadWindowDays: Number(schedLeadDays) || 30,
            notifyRoles: ['owner', 'administrator', 'manager'],
          }),
        }
      );
      setNotice(
        `Saved recurring audit check (${res.schedule.enabled ? res.schedule.cadence : 'Paused'}, ${res.schedule.leadWindowDays}-day lead window).`
      );
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to save recurring audit schedule.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunAuditNow = async () => {
    setRunningAuditCheck(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        run: {
          flaggedCount: number;
          notificationsDispatched: number;
          notifiedManagersCount: number;
        };
      }>(`/api/v1/restaurants/${restaurantId}/facilities/audit-schedule/run`, {
        method: 'POST',
        body: JSON.stringify({ forceNotify: true }),
      });
      setNotice(
        `Automated audit check completed: ${res.run.flaggedCount} upcoming/overdue deadline(s) detected, ${res.run.notificationsDispatched} alert(s) dispatched to ${res.run.notifiedManagersCount} manager(s).`
      );
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to run automated compliance audit check.');
    } finally {
      setRunningAuditCheck(false);
    }
  };

  const handleAcknowledgeAlert = async (alertId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/facilities/notifications/${encodeURIComponent(
          alertId
        )}/acknowledge`,
        { method: 'POST' }
      );
      setNotice('Manager alert acknowledged and recorded in the audit trail.');
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to acknowledge alert.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    setExporting(format);
    setError(null);
    setNotice(null);
    try {
      const qs = buildFilterQuery();
      const url = `/api/v1/restaurants/${restaurantId}/facilities/audit-trail/export?format=${format}${
        qs ? `&${qs}` : ''
      }`;
      const fallback = `compliance-audit-trail-r${restaurantId}-${todayIsoDate()}.${format}`;
      const { filename, sha256 } = await apiDownloadFile(url, fallback);
      setNotice(
        `Exported ${filename}${sha256 ? ` · SHA-256 ${sha256.slice(0, 16)}…` : ''}`
      );
    } catch (err: any) {
      setError(err?.message || `Failed to export ${format.toUpperCase()} audit log.`);
    } finally {
      setExporting(null);
    }
  };

  const handleLogInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ inspection: FacilityInspectionRecord }>(
        `/api/v1/restaurants/${restaurantId}/facilities/inspections`,
        {
          method: 'POST',
          body: JSON.stringify({
            inspectionType: inspType,
            title: inspTitle,
            inspectorName: inspInspector,
            authority: inspAuthority,
            inspectedAt: inspDate,
            nextDueDate: inspNextDue || undefined,
            score: inspScore ? Number(inspScore) : undefined,
            result: inspResult,
            findings: inspFindings,
            correctiveAction: inspAction,
          }),
        }
      );
      setNotice(`Logged facility inspection "${res.inspection.title}" and recorded audit entry.`);
      setInspInspector('');
      setInspFindings('');
      setInspAction('');
      setShowAddInspection(false);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to log facility inspection.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveInspectionEdit = async (inspectionId: string) => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/facilities/inspections/${encodeURIComponent(
          inspectionId
        )}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            result: editInspResult,
            nextDueDate: editInspNextDue,
            correctiveAction: editInspAction,
          }),
        }
      );
      setNotice('Updated facility inspection record and appended immutable audit entry.');
      setEditingInspectionId(null);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to update facility inspection.');
    } finally {
      setSubmitting(false);
    }
  };

  const deadlineSummary = alertsData?.summary;

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* Prominent 30-Day Compliance Warning Banner */}
      {deadlineSummary && deadlineSummary.totalUrgent30d > 0 && (
        <Compliance30DayAlertBanner
          expiredCount={deadlineSummary.expiredCount}
          expiringWithin30dCount={
            deadlineSummary.critical7dCount + deadlineSummary.expiringWithin30dCount
          }
          licencesCount={deadlineSummary.licencesExpiring30d}
          inspectionsCount={deadlineSummary.inspectionsDue30d}
          equipmentCount={deadlineSummary.equipmentDue30d}
          unreadManagerAlerts={alertsData?.unreadAlertCount ?? 0}
          onAction={canManage ? () => void handleRunAuditNow() : undefined}
          actionLabel={runningAuditCheck ? 'Notifying Managers…' : 'Notify Managers Now'}
        />
      )}

      {/* Recurring Automated Audit Check & Manager Notifications */}
      <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-sm flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#D97706]" />
              Recurring Automated Audit Check &amp; Manager Notifications
            </h2>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
              Automatically scans regulatory licences, inspection due dates, and equipment safety checks on a recurring schedule and notifies active managers.
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              disabled={runningAuditCheck}
              onClick={() => void handleRunAuditNow()}
              className="px-3.5 py-2 rounded-lg bg-[#3E2723] hover:bg-[#2C1E17] text-[#FFF8E7] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {runningAuditCheck ? 'Running Audit Check…' : 'Run Audit Check Now'}
            </button>
          )}
        </div>

        {canManage && (
          <form
            onSubmit={handleSaveSchedule}
            className="p-3.5 rounded-xl bg-[#FFF8E7]/70 dark:bg-[#1A110C] border border-[#E8DEC8] dark:border-[#3E2B21] grid grid-cols-1 md:grid-cols-12 gap-3 items-end text-xs"
          >
            <div className="md:col-span-3">
              <label className="flex items-center gap-2 font-medium cursor-pointer py-2">
                <input
                  type="checkbox"
                  checked={schedEnabled}
                  onChange={(e) => setSchedEnabled(e.target.checked)}
                  className="rounded border-[#E8DEC8]"
                />
                <span>Recurring Check {schedEnabled ? 'Active' : 'Paused'}</span>
              </label>
            </div>
            <div className="md:col-span-3">
              <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                Audit Cadence
              </label>
              <select
                value={schedCadence}
                onChange={(e) => setSchedCadence(e.target.value as AuditScheduleCadence)}
                className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2.5 py-1.5"
              >
                <option value="EVERY_12H">Every 12 Hours</option>
                <option value="DAILY">Daily (Every 24 Hours)</option>
                <option value="WEEKLY">Weekly</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                Deadline Alert Window
              </label>
              <select
                value={schedLeadDays}
                onChange={(e) => setSchedLeadDays(e.target.value)}
                className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2.5 py-1.5"
              >
                <option value="15">15 Days Before Expiry</option>
                <option value="30">30 Days Before Expiry (Recommended)</option>
                <option value="45">45 Days Before Expiry</option>
                <option value="60">60 Days Before Expiry</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={submitting}
                className="w-full px-3.5 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                Save Schedule
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[#FFF8E7]/50 dark:bg-[#1A110C] border border-[#E8DEC8] dark:border-[#3E2B21]">
            <p className="text-[#6B5142] dark:text-[#D4C2AD] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" /> Last Automated Sweep
            </p>
            <p className="font-mono font-semibold mt-1">
              {formatAuditTimestamp(alertsData?.schedule.lastRunAt)}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-[#FFF8E7]/50 dark:bg-[#1A110C] border border-[#E8DEC8] dark:border-[#3E2B21]">
            <p className="text-[#6B5142] dark:text-[#D4C2AD] flex items-center gap-1.5">
              <CalendarClock className="w-3.5 h-3.5" /> Next Scheduled Run
            </p>
            <p className="font-mono font-semibold mt-1">
              {alertsData?.schedule.enabled
                ? formatAuditTimestamp(alertsData?.schedule.nextRunAt)
                : 'Paused'}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-[#FFF8E7]/50 dark:bg-[#1A110C] border border-[#E8DEC8] dark:border-[#3E2B21]">
            <p className="text-[#6B5142] dark:text-[#D4C2AD]">
              Manager Recipients ({alertsData?.recipients.length ?? 0})
            </p>
            <p className="font-medium mt-1 truncate">
              {(alertsData?.recipients || []).length > 0
                ? alertsData!.recipients.map((r) => `${r.email} (${r.role})`).join(', ')
                : 'Active workspace owner & managers'}
            </p>
          </div>
        </div>

        {/* Dispatched Manager Deadline Alerts */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <h3 className="font-semibold text-[#3E2723] dark:text-[#FFF8E7]">
              Manager Deadline Notifications ({alertsData?.unreadAlertCount ?? 0} unread)
            </h3>
          </div>
          {!alertsData || alertsData.alerts.length === 0 ? (
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-2">
              No deadline alerts triggered yet. When any licence, inspection, or equipment check falls within the {schedLeadDays}-day window, managers are automatically notified here and in workspace notifications.
            </p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {alertsData.alerts.slice(0, 12).map((alert) => (
                <div
                  key={alert.id}
                  className={`p-3 rounded-xl border text-xs flex flex-wrap items-start justify-between gap-2.5 ${
                    alert.acknowledged
                      ? 'bg-[#FFF8E7]/30 dark:bg-[#1A110C]/60 border-[#E8DEC8] dark:border-[#3E2B21] opacity-75'
                      : alert.severity === 'EXPIRED' || alert.severity === 'CRITICAL'
                        ? 'bg-red-50/70 dark:bg-red-950/30 border-red-300 dark:border-red-800'
                        : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <ComplianceExpiryBadge daysRemaining={alert.daysRemaining} compact />
                      <span className="font-semibold text-[#3E2723] dark:text-[#FFF8E7]">
                        {alert.title}
                      </span>
                    </div>
                    <p className="text-[#6B5142] dark:text-[#D4C2AD]">{alert.message}</p>
                    <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                      Notified: {alert.recipientEmails.join(', ') || 'Managers'} ·{' '}
                      {formatAuditTimestamp(alert.createdAt)}
                      {alert.acknowledged && alert.acknowledgedBy
                        ? ` · Acknowledged by ${alert.acknowledgedBy}`
                        : ''}
                    </p>
                  </div>
                  {canManage && !alert.acknowledged && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleAcknowledgeAlert(alert.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Acknowledge
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21]">
          <p className="text-[#6B5142] dark:text-[#D4C2AD]">Audited Compliance Events</p>
          <p className="text-xl font-bold font-mono mt-1">{auditData?.summary.totalEvents ?? '—'}</p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21]">
          <p className="text-[#6B5142] dark:text-[#D4C2AD]">Regulatory Licence Edits</p>
          <p className="text-xl font-bold font-mono mt-1 text-emerald-700 dark:text-emerald-400">
            {auditData?.summary.regulatoryLicenceChanges ?? '—'}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21]">
          <p className="text-[#6B5142] dark:text-[#D4C2AD]">Expiry Date Changes</p>
          <p className="text-xl font-bold font-mono mt-1 text-amber-700 dark:text-amber-400">
            {auditData?.summary.expiryDateChanges ?? '—'}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21]">
          <p className="text-[#6B5142] dark:text-[#D4C2AD]">Facility Inspection Logs</p>
          <p className="text-xl font-bold font-mono mt-1 text-sky-700 dark:text-sky-400">
            {auditData?.summary.facilityInspectionEvents ?? '—'}
          </p>
        </div>
      </div>

      {/* Formal Facility Inspections Register */}
      <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-sm flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[#D97706]" />
              Facility Inspections Register
            </h2>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
              Track FSSAI hygiene audits, fire safety visits, municipal inspections, and follow-up due dates. Every log and update is captured in the immutable audit trail below.
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowAddInspection((v) => !v)}
              className="px-3.5 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {showAddInspection ? 'Cancel' : 'Log Facility Inspection'}
            </button>
          )}
        </div>

        {showAddInspection && canManage && (
          <form
            onSubmit={handleLogInspection}
            className="p-4 rounded-xl bg-[#FFF8E7]/70 dark:bg-[#1A110C] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-3 text-xs"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                  Inspection Category
                </label>
                <select
                  value={inspType}
                  onChange={(e) => {
                    const next = e.target.value as FacilityInspectionType;
                    setInspType(next);
                    const preset = FACILITY_INSPECTION_TYPES.find((t) => t.id === next);
                    if (preset) {
                      setInspAuthority(preset.defaultAuthority);
                      setInspTitle(preset.label);
                    }
                  }}
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-3 py-2"
                >
                  {FACILITY_INSPECTION_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                  Inspection Title
                </label>
                <input
                  required
                  value={inspTitle}
                  onChange={(e) => setInspTitle(e.target.value)}
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                  Inspecting Authority
                </label>
                <input
                  required
                  value={inspAuthority}
                  onChange={(e) => setInspAuthority(e.target.value)}
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-3 py-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                  Inspector Name
                </label>
                <input
                  required
                  value={inspInspector}
                  onChange={(e) => setInspInspector(e.target.value)}
                  placeholder="Officer / Auditor name"
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                  Inspection Date
                </label>
                <input
                  required
                  type="date"
                  value={inspDate}
                  onChange={(e) => setInspDate(e.target.value)}
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2.5 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                  Next Inspection Due
                </label>
                <input
                  type="date"
                  value={inspNextDue}
                  onChange={(e) => setInspNextDue(e.target.value)}
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2.5 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                  Result
                </label>
                <select
                  value={inspResult}
                  onChange={(e) => setInspResult(e.target.value as FacilityInspectionResult)}
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2.5 py-2"
                >
                  <option value="PASS">PASS</option>
                  <option value="PASS_WITH_OBSERVATIONS">PASS WITH OBSERVATIONS</option>
                  <option value="ACTION_REQUIRED">ACTION REQUIRED</option>
                  <option value="FAIL">FAIL</option>
                </select>
              </div>
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                  Score (0–100)
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={inspScore}
                  onChange={(e) => setInspScore(e.target.value)}
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2.5 py-2 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                  Findings / Observations
                </label>
                <input
                  value={inspFindings}
                  onChange={(e) => setInspFindings(e.target.value)}
                  placeholder="Optional inspection observations"
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                  Corrective Action
                </label>
                <input
                  value={inspAction}
                  onChange={(e) => setInspAction(e.target.value)}
                  placeholder="Optional remediation steps"
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-3 py-2"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Recording…' : 'Save Inspection & Log Audit Event'}
            </button>
          </form>
        )}

        {inspections.length === 0 ? (
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-3 text-center">
            No formal facility inspections recorded yet. Log an FSSAI, Fire Safety, Municipal, or internal hygiene audit above.
          </p>
        ) : (
          <div className="space-y-2.5">
            {inspections.map((insp) => {
              const isEditing = editingInspectionId === insp.id;
              const nextDueDays = daysUntilDate(insp.nextDueDate);
              return (
                <div
                  key={insp.id}
                  className="p-3.5 rounded-xl bg-[#FFF8E7]/60 dark:bg-[#1A110C] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-sm">{insp.title}</p>
                        {nextDueDays !== null && nextDueDays <= 30 && (
                          <ComplianceExpiryBadge
                            daysRemaining={nextDueDays}
                            labelPrefix="Next Inspection"
                            compact
                          />
                        )}
                      </div>
                      <p className="text-[#6B5142] dark:text-[#D4C2AD]">
                        {insp.authority} · Inspector: {insp.inspectorName} · Inspected:{' '}
                        <span className="font-mono">{insp.inspectedAt}</span>
                        {insp.nextDueDate && (
                          <>
                            {' '}
                            · Next Due: <span className="font-mono font-semibold">{insp.nextDueDate}</span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {typeof insp.score === 'number' && (
                        <span className="font-mono px-2 py-0.5 rounded bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21]">
                          {insp.score}/100
                        </span>
                      )}
                      <span className={`font-semibold ${inspectionResultClass(insp.result)}`}>
                        {insp.result.replace(/_/g, ' ')}
                      </span>
                      {canManage && !isEditing && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingInspectionId(insp.id);
                            setEditInspResult(insp.result);
                            setEditInspNextDue(insp.nextDueDate || '');
                            setEditInspAction(insp.correctiveAction || '');
                          }}
                          className="px-2.5 py-1 rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] hover:border-[#D97706] cursor-pointer"
                        >
                          Update
                        </button>
                      )}
                    </div>
                  </div>
                  {(insp.findings || insp.correctiveAction) && !isEditing && (
                    <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] space-y-0.5">
                      {insp.findings && <p>Findings: {insp.findings}</p>}
                      {insp.correctiveAction && <p>Corrective Action: {insp.correctiveAction}</p>}
                    </div>
                  )}
                  {isEditing && (
                    <div className="pt-2 border-t border-[#E8DEC8] dark:border-[#3E2B21] grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
                      <div>
                        <label className="block text-[11px] text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                          Result
                        </label>
                        <select
                          value={editInspResult}
                          onChange={(e) =>
                            setEditInspResult(e.target.value as FacilityInspectionResult)
                          }
                          className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2 py-1.5"
                        >
                          <option value="PASS">PASS</option>
                          <option value="PASS_WITH_OBSERVATIONS">PASS WITH OBSERVATIONS</option>
                          <option value="ACTION_REQUIRED">ACTION REQUIRED</option>
                          <option value="FAIL">FAIL</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                          Next Inspection Due
                        </label>
                        <input
                          type="date"
                          value={editInspNextDue}
                          onChange={(e) => setEditInspNextDue(e.target.value)}
                          className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2 py-1.5 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                          Corrective Action
                        </label>
                        <input
                          value={editInspAction}
                          onChange={(e) => setEditInspAction(e.target.value)}
                          className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2 py-1.5"
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleSaveInspectionEdit(insp.id)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingInspectionId(null)}
                          className="px-3 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Immutable Exportable Audit Trail */}
      <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-sm flex items-center gap-2">
              <History className="w-4 h-4 text-[#D97706]" />
              Immutable Compliance &amp; Expiry Audit Trail
            </h2>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
              Append-only ledger of all regulatory licence edits, expiry date renewals/adjustments, automated deadline checks, and facility inspections.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() => void handleExport('csv')}
              className="px-3.5 py-2 rounded-lg bg-[#3E2723] hover:bg-[#2C1E17] text-[#FFF8E7] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              {exporting === 'csv' ? 'Exporting CSV…' : 'Export CSV'}
            </button>
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() => void handleExport('json')}
              className="px-3.5 py-2 rounded-lg border border-[#3E2723] dark:border-[#D4C2AD] text-[#3E2723] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileJson className="w-3.5 h-3.5" />
              {exporting === 'json' ? 'Exporting JSON…' : 'Export JSON'}
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 text-xs">
          <div className="lg:col-span-5 flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: 'All Events' },
                { id: 'regulatory_licence', label: 'Licences' },
                { id: 'expiry_date', label: 'Expiry Dates' },
                { id: 'facility_inspection', label: 'Inspections' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDomainFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer transition-colors ${
                  domainFilter === tab.id
                    ? 'bg-[#D97706] text-white border-[#D97706]'
                    : 'bg-[#FFF8E7]/60 dark:bg-[#1A110C] border-[#E8DEC8] dark:border-[#3E2B21] text-[#3E2723] dark:text-[#FFF8E7]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="lg:col-span-3 flex items-center gap-1.5">
            <input
              type="date"
              aria-label="Filter from date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-2 py-1.5 font-mono"
            />
            <span className="text-[#6B5142] dark:text-[#D4C2AD]">to</span>
            <input
              type="date"
              aria-label="Filter to date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-2 py-1.5 font-mono"
            />
          </div>
          <div className="lg:col-span-4 relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#6B5142] dark:text-[#D4C2AD]" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search licence, inspector, date, actor…"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C]"
            />
          </div>
        </div>

        {/* Audit Entries List */}
        {loading && !auditData ? (
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-8 text-center">
            Loading compliance audit trail…
          </p>
        ) : !auditData || auditData.entries.length === 0 ? (
          <div className="py-8 text-center space-y-1.5">
            <ShieldCheck className="w-7 h-7 mx-auto text-[#D97706]/60" />
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              No matching compliance audit events yet. Register, edit, or renew a statutory licence, log a facility inspection, or run an automated audit check above.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E8DEC8]/70 dark:divide-[#3E2B21]">
            {auditData.entries.map((entry) => (
              <div key={entry.id} className="py-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${domainBadgeClass(
                        entry.domain
                      )}`}
                    >
                      {domainLabel(entry.domain)}
                    </span>
                    <span className="font-mono text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                      {entry.action}
                    </span>
                    <span className="font-semibold text-[#3E2723] dark:text-[#FFF8E7]">
                      {entry.targetLabel}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] font-mono">
                    {formatAuditTimestamp(entry.timestamp)}
                  </div>
                </div>

                <p className="text-[#3E2723] dark:text-[#FFF8E7]">{entry.summary}</p>

                {(entry.previousExpiryDate || entry.newExpiryDate) && (
                  <div className="inline-flex flex-wrap items-center gap-2 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px]">
                    <CalendarClock className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                    <span className="font-semibold text-amber-900 dark:text-amber-300">
                      Compliance Date:
                    </span>
                    <span className="font-mono">
                      {entry.previousExpiryDate ?? 'None'} → {entry.newExpiryDate ?? 'Removed'}
                    </span>
                    {entry.expiryDeltaDays !== null && entry.expiryDeltaDays !== 0 && (
                      <span className="font-mono font-bold text-amber-800 dark:text-amber-300">
                        ({entry.expiryDeltaDays > 0 ? `+${entry.expiryDeltaDays}` : entry.expiryDeltaDays}d)
                      </span>
                    )}
                  </div>
                )}

                {entry.changes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {entry.changes.map((chg) => (
                      <span
                        key={`${entry.id}-${chg.field}`}
                        className="px-2 py-0.5 rounded bg-[#FFF8E7] dark:bg-[#1A110C] border border-[#E8DEC8] dark:border-[#3E2B21] font-mono text-[11px]"
                      >
                        {chg.field}: {chg.previousValue === null ? '∅' : String(chg.previousValue)} →{' '}
                        {chg.newValue === null ? '∅' : String(chg.newValue)}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                  <span>
                    Actor: {entry.actorEmail || entry.actorUid}
                    {entry.actorRole ? ` (${entry.actorRole})` : ''} · Outlet: {entry.outletId}
                  </span>
                  <span className="font-mono uppercase">
                    Outcome: {entry.outcome} · ID #{entry.id}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
