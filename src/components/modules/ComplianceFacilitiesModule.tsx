import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  History,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
  Wrench,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
import { ComplianceAuditTrailPanel } from './ComplianceAuditTrailPanel';
import {
  Compliance30DayAlertBanner,
  ComplianceExpiryBadge,
} from './ComplianceWarningBadge';
import {
  STATUTORY_LICENCE_PRESETS,
  type CctvCameraRecord,
  type ComplianceEvaluation,
  type ComplianceLicenceRecord,
  type DailyChecklistRecord,
  type EnergyDeviceRecord,
  type EquipmentMaintenanceRecord,
  type HousekeepingTaskRecord,
} from '../../services/compliance-facilities-service';

export type ComplianceFacilitiesMode =
  | 'compliance_licences'
  | 'compliance_audit'
  | 'cctv_vision'
  | 'workforce_intelligence'
  | 'energy_management'
  | 'equipment_maintenance'
  | 'housekeeping';

interface ComplianceFacilitiesModuleProps {
  restaurantId: number;
  mode: ComplianceFacilitiesMode;
  canManage: boolean;
}

interface ComplianceItemWithEval extends ComplianceLicenceRecord {
  evaluation: ComplianceEvaluation;
}

interface ComplianceResponse {
  items: ComplianceItemWithEval[];
  summary: {
    totalCount: number;
    expiredCount: number;
    expiringSoonCount: number;
    activeCount: number;
    annualRenewalBudgetPaise: number;
  };
}

interface CctvWorkforceResponse {
  cameras: CctvCameraRecord[];
  privacyPolicy: {
    facialRecognitionDisabled: boolean;
    restroomsAndBreakAreasExcluded: boolean;
    automatedDisciplinaryPenaltiesDisabled: boolean;
  };
  bookmarks: Array<{
    id: string;
    orderNumber: string;
    status: string;
    totalInr: number;
    createdAt: string;
  }>;
  workforceSummary: {
    recordedOrdersCount: number;
    completedOrdersCount: number;
    inQueueCount: number;
    kdsStatus: string;
  };
}

interface EnergyEquipmentResponse {
  devices: EnergyDeviceRecord[];
  maintenance: EquipmentMaintenanceRecord[];
}

interface HousekeepingResponse {
  tasks: HousekeepingTaskRecord[];
  checklists: DailyChecklistRecord[];
}

function formatInrFromPaise(paise: number): string {
  const inr = Math.round((Number(paise) || 0) / 100);
  return `₹${inr.toLocaleString('en-IN')}`;
}

function nextYearIsoDate(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

function nextMonthIsoDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}

function daysUntilIso(isoDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(isoDate || ''))) return null;
  const refMs = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  const dueMs = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(refMs) || Number.isNaN(dueMs)) return null;
  return Math.round((dueMs - refMs) / (1000 * 60 * 60 * 24));
}

export function ComplianceFacilitiesModule({
  restaurantId,
  mode,
  canManage,
}: ComplianceFacilitiesModuleProps) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [complianceData, setComplianceData] = useState<ComplianceResponse | null>(null);
  const [cctvData, setCctvData] = useState<CctvWorkforceResponse | null>(null);
  const [energyData, setEnergyData] = useState<EnergyEquipmentResponse | null>(null);
  const [housekeepingData, setHousekeepingData] = useState<HousekeepingResponse | null>(null);

  // Compliance form state
  const [showAddLicence, setShowAddLicence] = useState(false);
  const [licName, setLicName] = useState<string>(STATUTORY_LICENCE_PRESETS[0].name);
  const [licNumber, setLicNumber] = useState('');
  const [licAuthority, setLicAuthority] = useState<string>(STATUTORY_LICENCE_PRESETS[0].authority);
  const [licExpiry, setLicExpiry] = useState<string>(nextYearIsoDate);
  const [licFeeInr, setLicFeeInr] = useState<string>(String(STATUTORY_LICENCE_PRESETS[0].defaultFeeInr));

  // Inline licence edit state (tracked by compliance audit trail)
  const [editingLicenceId, setEditingLicenceId] = useState<string | null>(null);
  const [editLicName, setEditLicName] = useState('');
  const [editLicNumber, setEditLicNumber] = useState('');
  const [editLicAuthority, setEditLicAuthority] = useState('');
  const [editLicExpiry, setEditLicExpiry] = useState('');
  const [editLicFeeInr, setEditLicFeeInr] = useState('0');

  // CCTV form state
  const [showAddCam, setShowAddCam] = useState(false);
  const [camName, setCamName] = useState('');
  const [camZone, setCamZone] = useState('');
  const [camProtocol, setCamProtocol] = useState('RTSP / ONVIF (Local NVR)');

  // Energy device form state
  const [showAddDevice, setShowAddDevice] = useState(false);
  const [devName, setDevName] = useState('');
  const [devType, setDevType] = useState('Coffee Brewer');
  const [devWatts, setDevWatts] = useState('1800');
  const [devDailyKwh, setDevDailyKwh] = useState('8.5');
  const [devBaselineKwh, setDevBaselineKwh] = useState('9.0');
  const [devProtected, setDevProtected] = useState(true);

  // Maintenance task form state
  const [showAddMaint, setShowAddMaint] = useState(false);
  const [maintEquipment, setMaintEquipment] = useState('');
  const [maintTaskType, setMaintTaskType] = useState('Descaling & Gasket Check');
  const [maintDue, setMaintDue] = useState<string>(nextMonthIsoDate);
  const [maintFreq, setMaintFreq] = useState('30');
  const [maintTech, setMaintTech] = useState('');

  // Housekeeping task form state
  const [showAddHkTask, setShowAddHkTask] = useState(false);
  const [hkZone, setHkZone] = useState('Dining & Front Counter');
  const [hkTitle, setHkTitle] = useState('');
  const [hkPriority, setHkPriority] = useState<'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'>('HIGH');
  const [hkSla, setHkSla] = useState('10');
  const [hkAssigned, setHkAssigned] = useState('Floor Team');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setComplianceData(null);
    setCctvData(null);
    setEnergyData(null);
    setHousekeepingData(null);
    try {
      if (mode === 'compliance_licences') {
        const res = await apiRequest<ComplianceResponse>(
          `/api/v1/restaurants/${restaurantId}/facilities/compliance`
        );
        setComplianceData(res);
      } else if (mode === 'cctv_vision' || mode === 'workforce_intelligence') {
        const res = await apiRequest<CctvWorkforceResponse>(
          `/api/v1/restaurants/${restaurantId}/facilities/cctv-workforce`
        );
        setCctvData(res);
      } else if (mode === 'energy_management' || mode === 'equipment_maintenance') {
        const res = await apiRequest<EnergyEquipmentResponse>(
          `/api/v1/restaurants/${restaurantId}/facilities/energy-equipment`
        );
        setEnergyData(res);
      } else if (mode === 'housekeeping') {
        const res = await apiRequest<HousekeepingResponse>(
          `/api/v1/restaurants/${restaurantId}/facilities/housekeeping`
        );
        setHousekeepingData(res);
      } else if (mode === 'compliance_audit') {
        // Handled internally by ComplianceAuditTrailPanel
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load compliance & facilities records.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, mode]);

  useEffect(() => {
    setNotice(null);
    void loadData();
  }, [loadData]);

  // Compliance handlers
  const handleRegisterLicence = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ item: ComplianceItemWithEval }>(
        `/api/v1/restaurants/${restaurantId}/facilities/compliance`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: licName,
            licenceNumber: licNumber,
            authority: licAuthority,
            expiryDate: licExpiry,
            renewalFeePaise: Math.max(0, Math.round((Number(licFeeInr) || 0) * 100)),
          }),
        }
      );
      setNotice(`Registered ${res.item.name} (${res.item.licenceNumber}).`);
      setLicNumber('');
      setShowAddLicence(false);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to register statutory licence.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRenewLicence = async (licenceId: string) => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ item: ComplianceItemWithEval }>(
        `/api/v1/restaurants/${restaurantId}/facilities/compliance/${encodeURIComponent(licenceId)}/renew`,
        { method: 'POST', body: JSON.stringify({ years: 1 }) }
      );
      setNotice(`Renewed ${res.item.name} through ${res.item.expiryDate}.`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to renew licence.');
    } finally {
      setSubmitting(false);
    }
  };

  const startEditingLicence = (item: ComplianceItemWithEval) => {
    setEditingLicenceId(item.id);
    setEditLicName(item.name);
    setEditLicNumber(item.licenceNumber);
    setEditLicAuthority(item.authority);
    setEditLicExpiry(item.expiryDate);
    setEditLicFeeInr(String(Math.round((Number(item.renewalFeePaise) || 0) / 100)));
  };

  const handleUpdateLicence = async (licenceId: string) => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ item: ComplianceItemWithEval }>(
        `/api/v1/restaurants/${restaurantId}/facilities/compliance/${encodeURIComponent(licenceId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            name: editLicName,
            licenceNumber: editLicNumber,
            authority: editLicAuthority,
            expiryDate: editLicExpiry,
            renewalFeePaise: Math.max(0, Math.round((Number(editLicFeeInr) || 0) * 100)),
          }),
        }
      );
      setNotice(`Updated ${res.item.name} (expiry ${res.item.expiryDate}) and logged audit entry.`);
      setEditingLicenceId(null);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update statutory licence.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteLicence = async (licenceId: string, name: string) => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/facilities/compliance/${encodeURIComponent(licenceId)}`,
        { method: 'DELETE' }
      );
      setNotice(`Removed ${name} from the statutory register.`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete licence.');
    } finally {
      setSubmitting(false);
    }
  };

  // CCTV handlers
  const handleAddCamera = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ camera: CctvCameraRecord }>(
        `/api/v1/restaurants/${restaurantId}/facilities/cctv`,
        {
          method: 'POST',
          body: JSON.stringify({ name: camName, zone: camZone, protocol: camProtocol }),
        }
      );
      setNotice(`Registered camera ${res.camera.name} (awaiting local NVR/ONVIF gateway).`);
      setCamName('');
      setCamZone('');
      setShowAddCam(false);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to register camera.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteCamera = async (cameraId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/facilities/cctv/${encodeURIComponent(cameraId)}`,
        { method: 'DELETE' }
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to remove camera.');
    } finally {
      setSubmitting(false);
    }
  };

  // Energy & Equipment handlers
  const handleAddEnergyDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ device: EnergyDeviceRecord }>(
        `/api/v1/restaurants/${restaurantId}/facilities/energy-devices`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: devName,
            equipmentType: devType,
            watts: Number(devWatts) || 0,
            dailyKwh: Number(devDailyKwh) || 0,
            baselineKwh: Number(devBaselineKwh) || 0,
            isProtectedFromCutoff: devProtected,
          }),
        }
      );
      setNotice(`Saved energy profile for ${res.device.name}.`);
      setDevName('');
      setShowAddDevice(false);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to register energy device.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddMaintenanceTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ task: EquipmentMaintenanceRecord }>(
        `/api/v1/restaurants/${restaurantId}/facilities/equipment-maintenance`,
        {
          method: 'POST',
          body: JSON.stringify({
            equipmentName: maintEquipment,
            taskType: maintTaskType,
            nextDueAt: maintDue,
            frequencyDays: Number(maintFreq) || 30,
            technician: maintTech || 'Internal Technician',
          }),
        }
      );
      setNotice(`Scheduled maintenance for ${res.task.equipmentName}.`);
      setMaintEquipment('');
      setShowAddMaint(false);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to schedule maintenance task.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteMaintenance = async (taskId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/facilities/equipment-maintenance/${encodeURIComponent(taskId)}/complete`,
        { method: 'POST', body: JSON.stringify({ notes: 'Verified during scheduled check' }) }
      );
      setNotice('Maintenance task marked verified and completed.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to complete maintenance task.');
    } finally {
      setSubmitting(false);
    }
  };

  // Housekeeping handlers
  const handleAddHousekeepingTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/facilities/housekeeping/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          zone: hkZone,
          title: hkTitle,
          priority: hkPriority,
          slaMinutes: Number(hkSla) || 10,
          assignedTo: hkAssigned,
        }),
      });
      setNotice('Added housekeeping hygiene SLA task.');
      setHkTitle('');
      setShowAddHkTask(false);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to add housekeeping task.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteHousekeepingTask = async (taskId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/facilities/housekeeping/tasks/${encodeURIComponent(taskId)}/complete`,
        { method: 'POST' }
      );
      setNotice('Housekeeping task verified.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update task.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateChecklist = async (checklistType: 'OPENING' | 'CLOSING') => {
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/facilities/housekeeping/checklists`, {
        method: 'POST',
        body: JSON.stringify({
          checklistType,
          date: new Date().toISOString().slice(0, 10),
        }),
      });
      setNotice(`Initialized today's ${checklistType.toLowerCase()} checklist.`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to create checklist.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleChecklistItem = async (checklistId: string, itemId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{ checklist: DailyChecklistRecord }>(
        `/api/v1/restaurants/${restaurantId}/facilities/housekeeping/checklists/${encodeURIComponent(checklistId)}/toggle`,
        { method: 'POST', body: JSON.stringify({ itemId }) }
      );
      setHousekeepingData((prev) =>
        prev
          ? {
              ...prev,
              checklists: prev.checklists.map((c) =>
                c.id === checklistId ? res.checklist : c
              ),
            }
          : prev
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to toggle checklist item.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 p-4 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* 1. COMPLIANCE & LICENCES */}
      {mode === 'compliance_licences' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7] flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#C66A32] dark:text-[#D6A437]" />
                <span>Statutory Compliance &amp; Licences Register</span>
              </h1>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                India &amp; Tamil Nadu regulatory tracker · 90/60/30/15/7/3/1-day automated countdown alerts
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadData()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setShowAddLicence((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showAddLicence ? 'Cancel' : 'Register Statutory Licence'}
                </button>
              )}
            </div>
          </div>

          {complianceData &&
            complianceData.summary.expiredCount + complianceData.summary.expiringSoonCount > 0 && (
              <Compliance30DayAlertBanner
                expiredCount={complianceData.summary.expiredCount}
                expiringWithin30dCount={complianceData.summary.expiringSoonCount}
                licencesCount={
                  complianceData.summary.expiredCount + complianceData.summary.expiringSoonCount
                }
                inspectionsCount={0}
                equipmentCount={0}
              />
            )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
            <div className="p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <p className="text-[#6B5142] dark:text-[#D4C2AD]">Expired</p>
              <p
                className={`text-xl font-bold font-mono mt-1 ${
                  (complianceData?.summary.expiredCount || 0) > 0 ? 'text-red-600 dark:text-red-400' : ''
                }`}
              >
                {complianceData?.summary.expiredCount ?? '—'}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <p className="text-[#6B5142] dark:text-[#D4C2AD]">Expiring ≤ 30 Days</p>
              <p
                className={`text-xl font-bold font-mono mt-1 ${
                  (complianceData?.summary.expiringSoonCount || 0) > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : ''
                }`}
              >
                {complianceData?.summary.expiringSoonCount ?? '—'}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <p className="text-[#6B5142] dark:text-[#D4C2AD]">Active / Compliant</p>
              <p className="text-xl font-bold font-mono mt-1 text-emerald-700 dark:text-emerald-400">
                {complianceData?.summary.activeCount ?? '—'}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <p className="text-[#6B5142] dark:text-[#D4C2AD]">Annual Renewal Budget</p>
              <p className="text-xl font-bold font-mono mt-1">
                {complianceData ? formatInrFromPaise(complianceData.summary.annualRenewalBudgetPaise) : '—'}
              </p>
            </div>
          </div>

          {showAddLicence && canManage && (
            <form
              onSubmit={handleRegisterLicence}
              className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display font-semibold text-sm">Add Statutory Licence / Registration</h2>
                <div className="flex flex-wrap gap-1.5">
                  {STATUTORY_LICENCE_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => {
                        setLicName(preset.name);
                        setLicAuthority(preset.authority);
                        setLicFeeInr(String(preset.defaultFeeInr));
                      }}
                      className="px-2.5 py-1 rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#2C1E17] hover:border-[#D6A437] text-[11px] cursor-pointer"
                    >
                      {preset.name.split(' ')[0]}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                <div className="md:col-span-2">
                  <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                    Licence / Registration Name
                  </label>
                  <input
                    required
                    value={licName}
                    onChange={(e) => setLicName(e.target.value)}
                    placeholder="FSSAI Food Business Licence"
                    className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                    Registration Number
                  </label>
                  <input
                    required
                    value={licNumber}
                    onChange={(e) => setLicNumber(e.target.value)}
                    placeholder="12426001000123"
                    className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                    Issuing Authority
                  </label>
                  <input
                    required
                    value={licAuthority}
                    onChange={(e) => setLicAuthority(e.target.value)}
                    className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">
                    Expiry Date &amp; Fee (INR)
                  </label>
                  <div className="flex gap-2">
                    <input
                      required
                      type="date"
                      value={licExpiry}
                      onChange={(e) => setLicExpiry(e.target.value)}
                      className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-2 py-2 font-mono"
                    />
                    <input
                      type="number"
                      min="0"
                      value={licFeeInr}
                      onChange={(e) => setLicFeeInr(e.target.value)}
                      placeholder="Fee ₹"
                      className="w-24 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-2 py-2 font-mono"
                    />
                  </div>
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Saving…' : 'Save Licence to Register'}
              </button>
            </form>
          )}

          <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] overflow-x-auto">
            {loading && !complianceData ? (
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-6 text-center">
                Loading statutory licences…
              </p>
            ) : !complianceData || complianceData.items.length === 0 ? (
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-6 text-center">
                {!complianceData ? 'Licence records unavailable.' : 'No statutory licences registered yet. Register licences to track renewals.'}
              </p>
            ) : (
              <ResponsiveTableContainer ariaLabel="Statutory compliance licences register table">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#E8DEC8] dark:border-[#3E2B21] text-left text-[#6B5142] dark:text-[#D4C2AD]">
                      <th className="py-2 pr-3">Licence / Registration</th>
                      <th className="py-2 pr-3">Number</th>
                      <th className="py-2 pr-3">Authority</th>
                      <th className="py-2 pr-3">Expiry</th>
                      <th className="py-2 pr-3 text-right">Renewal Fee</th>
                      <th className="py-2 pr-3">Countdown &amp; Status</th>
                      {canManage && <th className="py-2 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8DEC8]/70 dark:divide-[#3E2B21]">
                    {complianceData.items.map((item) => {
                      const isEditing = editingLicenceId === item.id;
                      if (isEditing) {
                        return (
                          <tr key={item.id} className="bg-[#FFF8E7]/60 dark:bg-[#1A110C]">
                            <td className="py-2 pr-2">
                              <input
                                value={editLicName}
                                onChange={(e) => setEditLicName(e.target.value)}
                                aria-label="Edit licence name"
                                className="w-full rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2 py-1"
                              />
                            </td>
                            <td className="py-2 pr-2">
                              <input
                                value={editLicNumber}
                                onChange={(e) => setEditLicNumber(e.target.value)}
                                aria-label="Edit registration number"
                                className="w-full rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2 py-1 font-mono"
                              />
                            </td>
                            <td className="py-2 pr-2">
                              <input
                                value={editLicAuthority}
                                onChange={(e) => setEditLicAuthority(e.target.value)}
                                aria-label="Edit authority"
                                className="w-full rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2 py-1"
                              />
                            </td>
                            <td className="py-2 pr-2">
                              <input
                                type="date"
                                value={editLicExpiry}
                                onChange={(e) => setEditLicExpiry(e.target.value)}
                                aria-label="Edit expiry date"
                                className="w-full rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2 py-1 font-mono"
                              />
                            </td>
                            <td className="py-2 pr-2">
                              <input
                                type="number"
                                min="0"
                                value={editLicFeeInr}
                                onChange={(e) => setEditLicFeeInr(e.target.value)}
                                aria-label="Edit renewal fee INR"
                                className="w-20 rounded border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] px-2 py-1 font-mono text-right"
                              />
                            </td>
                            <td className="py-2 pr-2 text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                              Logged to Audit Trail
                            </td>
                            <td className="py-2 text-right whitespace-nowrap space-x-1.5">
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => void handleUpdateLicence(item.id)}
                                className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingLicenceId(null)}
                                className="px-2 py-1 rounded border border-[#E8DEC8] dark:border-[#3E2B21] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </td>
                          </tr>
                        );
                      }
                      return (
                        <tr
                          key={item.id}
                          className={
                            item.evaluation.daysRemaining <= 30
                              ? item.evaluation.daysRemaining <= 7
                                ? 'bg-red-50/40 dark:bg-red-950/20'
                                : 'bg-amber-50/40 dark:bg-amber-950/15'
                              : undefined
                          }
                        >
                          <td className="py-2.5 pr-3 font-semibold">{item.name}</td>
                          <td className="py-2.5 pr-3 font-mono">{item.licenceNumber}</td>
                          <td className="py-2.5 pr-3 text-[#6B5142] dark:text-[#D4C2AD]">{item.authority}</td>
                          <td className="py-2.5 pr-3 font-mono">{item.expiryDate}</td>
                          <td className="py-2.5 pr-3 text-right font-mono">
                            {formatInrFromPaise(item.renewalFeePaise)}
                          </td>
                          <td className="py-2.5 pr-3">
                            <ComplianceExpiryBadge daysRemaining={item.evaluation.daysRemaining} />
                          </td>
                          {canManage && (
                            <td className="py-2.5 text-right whitespace-nowrap space-x-1.5">
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => startEditingLicence(item)}
                                aria-label={`Edit ${item.name}`}
                                className="px-2 py-1 rounded border border-[#E8DEC8] dark:border-[#3E2B21] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => void handleRenewLicence(item.id)}
                                className="px-2.5 py-1 rounded border border-[#E8DEC8] dark:border-[#3E2B21] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] font-medium cursor-pointer"
                              >
                                Renew +1y
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => void handleDeleteLicence(item.id, item.name)}
                                aria-label={`Remove ${item.name}`}
                                className="p-1.5 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer inline-flex items-center"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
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

      {/* 2. CCTV & VISION AI */}
      {mode === 'cctv_vision' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7] flex items-center gap-2">
                <Camera className="w-5 h-5 text-[#C66A32] dark:text-[#D6A437]" />
                <span>Paanagam Vision AI &amp; CCTV Local Gateway</span>
              </h1>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                Requires authenticated local NVR/ONVIF gateway · Facial recognition disabled by default · Restrooms &amp; break areas excluded
              </p>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => setShowAddCam((v) => !v)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {showAddCam ? 'Cancel' : 'Register Camera Endpoint'}
              </button>
            )}
          </div>

          {showAddCam && canManage && (
            <form
              onSubmit={handleAddCamera}
              className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] grid grid-cols-1 md:grid-cols-4 gap-3 text-xs items-end"
            >
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">Camera Name</label>
                <input
                  required
                  value={camName}
                  onChange={(e) => setCamName(e.target.value)}
                  placeholder="CAM-01 Cash Counter"
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">Zone</label>
                <input
                  required
                  value={camZone}
                  onChange={(e) => setCamZone(e.target.value)}
                  placeholder="Front Counter & Drawer"
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">Protocol</label>
                <input
                  value={camProtocol}
                  onChange={(e) => setCamProtocol(e.target.value)}
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer"
              >
                Save Camera
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(cctvData?.cameras || []).length === 0 ? (
              <div className="md:col-span-3 p-6 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs text-center text-[#6B5142] dark:text-[#D4C2AD]">
                {!cctvData ? (loading ? 'Loading camera records…' : 'Camera records unavailable.') : 'No local NVR/ONVIF cameras registered yet. Register approved operational zones only.'}
              </div>
            ) : (
              cctvData!.cameras.map((cam) => (
                <div
                  key={cam.id}
                  className="p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm">{cam.name}</p>
                      <p className="text-[#6B5142] dark:text-[#D4C2AD]">{cam.zone}</p>
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteCamera(cam.id)}
                        aria-label={`Delete ${cam.name}`}
                        className="p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-[#6B5142] dark:text-[#D4C2AD]">{cam.protocol}</p>
                  <p className="font-semibold text-amber-700 dark:text-amber-400">
                    {cam.gatewayStatus === 'ONLINE' ? 'Local Gateway Online' : 'Requires Local Gateway'}
                  </p>
                </div>
              ))
            )}
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-2 text-xs">
            <h2 className="font-display font-semibold text-sm">POS &amp; Order Video Bookmark Index</h2>
            {(cctvData?.bookmarks || []).length === 0 ? (
              <p className="text-[#6B5142] dark:text-[#D4C2AD] py-2">
                No order timestamps indexed yet. Verified order events appear here for local NVR bookmark lookup.
              </p>
            ) : (
              cctvData!.bookmarks.map((bm) => (
                <div
                  key={bm.id}
                  className="flex flex-wrap justify-between gap-2 py-2 border-b border-[#E8DEC8]/60 dark:border-[#3E2B21] last:border-b-0"
                >
                  <span className="font-mono">
                    {bm.orderNumber} · {bm.status.toUpperCase()} · ₹{bm.totalInr.toLocaleString('en-IN')}
                  </span>
                  <span className="text-[#6B5142] dark:text-[#D4C2AD]">
                    {bm.createdAt ? new Date(bm.createdAt).toLocaleString('en-IN') : 'Awaiting NVR sync'}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 3. WORKFORCE PRODUCTIVITY INTELLIGENCE */}
      {mode === 'workforce_intelligence' && (
        <div className="space-y-5">
          <div>
            <h1 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7] flex items-center gap-2">
              <Users className="w-5 h-5 text-[#C66A32] dark:text-[#D6A437]" />
              <span>Workforce Productivity Intelligence</span>
            </h1>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
              Anonymous workstation coverage &amp; order preparation flow · No automated disciplinary penalties
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <p className="text-[#6B5142] dark:text-[#D4C2AD]">Recorded Orders</p>
              <p className="text-2xl font-bold font-mono mt-1">
                {cctvData?.workforceSummary.recordedOrdersCount ?? '—'}
              </p>
            </div>
            <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <p className="text-[#6B5142] dark:text-[#D4C2AD]">Completed / In Queue</p>
              <p className="text-2xl font-bold font-mono mt-1">
                {cctvData?.workforceSummary.completedOrdersCount ?? '—'} /{' '}
                {cctvData?.workforceSummary.inQueueCount ?? '—'}
              </p>
            </div>
            <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <p className="text-[#6B5142] dark:text-[#D4C2AD]">Workstation Flow Status</p>
              <p className="text-sm font-semibold mt-2">
                {cctvData?.workforceSummary.kdsStatus || 'Live POS flow not verified'}
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#FFF8E7] dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs text-[#6B5142] dark:text-[#D4C2AD] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>
              Governance lock active: Facial recognition disabled, restrooms &amp; break areas excluded, and automated disciplinary penalties permanently disabled.
            </span>
          </div>
        </div>
      )}

      {/* 4. ENERGY MANAGEMENT & 5. EQUIPMENT MAINTENANCE */}
      {(mode === 'energy_management' || mode === 'equipment_maintenance') && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7] flex items-center gap-2">
                {mode === 'energy_management' ? (
                  <Zap className="w-5 h-5 text-[#D97706]" />
                ) : (
                  <Wrench className="w-5 h-5 text-[#C66A32] dark:text-[#D6A437]" />
                )}
                <span>
                  {mode === 'energy_management'
                    ? 'Paanagam Energy AI & Tariff Monitor'
                    : 'Predictive Maintenance & Protected Equipment'}
                </span>
              </h1>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                Critical equipment (Freezers, Coffee Brewers, Fryers, POS, NVR, UPS) is locked against software-controlled automatic power cutoff
              </p>
            </div>
            {canManage && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddDevice((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showAddDevice ? 'Cancel' : 'Add Monitored Asset'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddMaint((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showAddMaint ? 'Cancel' : 'Schedule Maintenance'}
                </button>
              </div>
            )}
          </div>

          {showAddDevice && canManage && (
            <form
              onSubmit={handleAddEnergyDevice}
              className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-3 text-xs"
            >
              <h2 className="font-display font-semibold text-sm">Register Energy-Monitored Equipment</h2>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                <input
                  required
                  value={devName}
                  onChange={(e) => setDevName(e.target.value)}
                  placeholder="Filter Coffee Boiler #1"
                  className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2"
                />
                <input
                  required
                  value={devType}
                  onChange={(e) => setDevType(e.target.value)}
                  placeholder="Coffee Brewer / Freezer / AC"
                  className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2"
                />
                <input
                  type="number"
                  min="0"
                  value={devWatts}
                  onChange={(e) => setDevWatts(e.target.value)}
                  placeholder="Watts"
                  className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2 font-mono"
                />
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={devDailyKwh}
                  onChange={(e) => setDevDailyKwh(e.target.value)}
                  placeholder="Daily kWh"
                  className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2 font-mono"
                />
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={devBaselineKwh}
                  onChange={(e) => setDevBaselineKwh(e.target.value)}
                  placeholder="Baseline kWh"
                  className="rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2 font-mono"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={devProtected}
                    onChange={(e) => setDevProtected(e.target.checked)}
                  />
                  <span>Lock Protected Cutoff Exemption (Freezers, Brewers, POS, NVR, UPS auto-locked)</span>
                </label>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer"
                >
                  Save Asset
                </button>
              </div>
            </form>
          )}

          {showAddMaint && canManage && (
            <form
              onSubmit={handleAddMaintenanceTask}
              className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] grid grid-cols-1 md:grid-cols-5 gap-3 text-xs items-end"
            >
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">Equipment Name</label>
                <input
                  required
                  value={maintEquipment}
                  onChange={(e) => setMaintEquipment(e.target.value)}
                  placeholder="Deep Freezer #1"
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">Maintenance Task</label>
                <input
                  required
                  value={maintTaskType}
                  onChange={(e) => setMaintTaskType(e.target.value)}
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">Next Due Date</label>
                <input
                  required
                  type="date"
                  value={maintDue}
                  onChange={(e) => setMaintDue(e.target.value)}
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2 font-mono"
                />
              </div>
              <div className="flex gap-2">
                <div className="w-20">
                  <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">Days</label>
                  <input
                    type="number"
                    min="1"
                    value={maintFreq}
                    onChange={(e) => setMaintFreq(e.target.value)}
                    className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-2 py-2 font-mono"
                  />
                </div>
                <div className="flex-1">
                  <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">Technician</label>
                  <input
                    value={maintTech}
                    onChange={(e) => setMaintTech(e.target.value)}
                    placeholder="Service partner"
                    className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-2.5 py-2"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer"
              >
                Schedule Task
              </button>
            </form>
          )}

          {/* Energy Devices Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(energyData?.devices || []).length === 0 ? (
              <div className="md:col-span-2 p-6 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs text-center text-[#6B5142] dark:text-[#D4C2AD]">
                {!energyData ? (loading ? 'Loading equipment records…' : 'Equipment records unavailable.') : 'No energy-monitored equipment logged yet. Add cafe assets to track energy baselines.'}
              </div>
            ) : (
              energyData!.devices.map((dev) => (
                <div
                  key={dev.id}
                  className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-sm">{dev.name}</h3>
                      <p className="text-[#6B5142] dark:text-[#D4C2AD]">
                        {dev.equipmentType} · {dev.voltage}V · PF {dev.powerFactor}
                      </p>
                    </div>
                    <span
                      className={`font-semibold ${
                        dev.status === 'ANOMALY'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {dev.status}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono">
                    <div className="p-2 rounded bg-[#FFF8E7] dark:bg-[#2C1E17]">Load: {dev.watts}W</div>
                    <div className="p-2 rounded bg-[#FFF8E7] dark:bg-[#2C1E17]">Today: {dev.dailyKwh} kWh</div>
                    <div className="p-2 rounded bg-[#FFF8E7] dark:bg-[#2C1E17]">Base: {dev.baselineKwh} kWh</div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#E8DEC8]/70 dark:border-[#3E2B21]">
                    {dev.isProtectedFromCutoff ? (
                      <span className="inline-flex items-center gap-1.5 text-[#C66A32] dark:text-[#D6A437] font-semibold">
                        <Lock className="w-3.5 h-3.5" /> Protected Cutoff Exemption Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                        <ShieldCheck className="w-3.5 h-3.5" /> Non-critical Schedule Eligible
                      </span>
                    )}
                    <span className="text-[#6B5142] dark:text-[#D4C2AD]">
                      {dev.hardwareConnected ? 'Live IoT' : 'Requires Local IoT Gateway'}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Preventive Maintenance Schedule */}
          <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-3 text-xs">
            <h2 className="font-display text-sm font-bold flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />
              <span>Preventive Equipment Maintenance Schedule ({energyData?.maintenance.length ?? '—'})</span>
            </h2>
            {(energyData?.maintenance || []).length === 0 ? (
              <p className="text-[#6B5142] dark:text-[#D4C2AD] py-2">
                {!energyData ? (loading ? 'Loading maintenance records…' : 'Maintenance records unavailable.') : 'No preventive maintenance tasks scheduled yet.'}
              </p>
            ) : (
              <div className="space-y-2">
                {energyData!.maintenance.map((m) => {
                  const dueDays = m.status === 'COMPLETED' ? null : daysUntilIso(m.nextDueAt);
                  return (
                    <div
                      key={m.id}
                      className={`p-3.5 rounded-lg flex flex-wrap items-center justify-between gap-2 ${
                        dueDays !== null && dueDays <= 30
                          ? dueDays <= 7
                            ? 'bg-red-50/70 dark:bg-red-950/30 border border-red-300 dark:border-red-800'
                            : 'bg-amber-50/70 dark:bg-amber-950/25 border border-amber-300 dark:border-amber-800'
                          : 'bg-[#FFF8E7]/70 dark:bg-[#2C1E17]'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold">
                            {m.equipmentName} · {m.taskType}
                          </p>
                          {dueDays !== null && dueDays <= 30 && (
                            <ComplianceExpiryBadge daysRemaining={dueDays} compact />
                          )}
                        </div>
                        <p className="text-[#6B5142] dark:text-[#D4C2AD]">
                          Due: {m.nextDueAt} · Every {m.frequencyDays}d · Tech: {m.technician} ·{' '}
                          {m.isProtectedEquipment ? 'Protected Asset (No Auto-Cutoff)' : 'Standard'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold">{m.status}</span>
                        {canManage && m.status !== 'COMPLETED' && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleCompleteMaintenance(m.id)}
                            className="px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                          >
                            Complete Task
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. HOUSEKEEPING, HYGIENE SLA & OPENING/CLOSING CHECKLISTS */}
      {mode === 'housekeeping' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7] flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5 text-[#C66A32] dark:text-[#D6A437]" />
                <span>Paanagam Hygiene AI, Housekeeping &amp; Daily Checklists</span>
              </h1>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                Configurable SLA escalation (Immediate spill · 3m table · 10m QR restroom check, zero restroom cameras) &amp; Opening/Closing checklists
              </p>
            </div>
            {canManage && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleCreateChecklist('OPENING')}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] cursor-pointer"
                >
                  + Opening Checklist
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleCreateChecklist('CLOSING')}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] cursor-pointer"
                >
                  + Closing Checklist
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddHkTask((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showAddHkTask ? 'Cancel' : 'New Hygiene Task'}
                </button>
              </div>
            )}
          </div>

          {showAddHkTask && canManage && (
            <form
              onSubmit={handleAddHousekeepingTask}
              className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] grid grid-cols-1 md:grid-cols-5 gap-3 text-xs items-end"
            >
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">Zone</label>
                <input
                  required
                  value={hkZone}
                  onChange={(e) => setHkZone(e.target.value)}
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">Task Title</label>
                <input
                  required
                  value={hkTitle}
                  onChange={(e) => setHkTitle(e.target.value)}
                  placeholder="Table turnover & sanitization"
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2"
                />
              </div>
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">Priority</label>
                  <select
                    value={hkPriority}
                    onChange={(e) =>
                      setHkPriority(e.target.value as 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW')
                    }
                    className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-2 py-2"
                  >
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="HIGH">HIGH</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="LOW">LOW</option>
                  </select>
                </div>
                <div className="w-20">
                  <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">SLA (m)</label>
                  <input
                    type="number"
                    min="1"
                    value={hkSla}
                    onChange={(e) => setHkSla(e.target.value)}
                    className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-2 py-2 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[#6B5142] dark:text-[#D4C2AD] mb-1">Assigned To</label>
                <input
                  value={hkAssigned}
                  onChange={(e) => setHkAssigned(e.target.value)}
                  className="w-full rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1A110C] px-3 py-2"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer"
              >
                Create Task
              </button>
            </form>
          )}

          {/* SLA Tasks */}
          <div className="space-y-3">
            {(housekeepingData?.tasks || []).length === 0 ? (
              <div className="p-5 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs text-center text-[#6B5142] dark:text-[#D4C2AD]">
                No housekeeping SLA tasks logged yet. Create a hygiene task or initialize today&apos;s Opening/Closing checklist.
              </div>
            ) : (
              housekeepingData!.tasks.map((t) => (
                <div
                  key={t.id}
                  className="p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-sm">
                      {t.zone} — {t.title}
                    </p>
                    <p className="text-[#6B5142] dark:text-[#D4C2AD]">
                      Priority: {t.priority} · SLA {t.slaMinutes} min · Assigned: {t.assignedTo}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold">{t.status}</span>
                    {canManage && t.status !== 'COMPLETED' && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleCompleteHousekeepingTask(t.id)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                      >
                        Mark Verified
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Opening & Closing Operational Checklists */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(housekeepingData?.checklists || []).map((chk) => (
              <div
                key={chk.id}
                className="p-4 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {chk.checklistType} CHECKLIST ({chk.date})
                  </span>
                  <span className="font-mono">
                    {chk.items.filter((i) => i.done).length}/{chk.items.length} Done
                  </span>
                </div>
                <div className="space-y-1.5">
                  {chk.items.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      disabled={!canManage || submitting}
                      onClick={() => void handleToggleChecklistItem(chk.id, it.id)}
                      className="w-full p-2.5 rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] flex items-center justify-between gap-2 text-left cursor-pointer disabled:cursor-default"
                    >
                      <span className={it.done ? 'line-through text-[#6B5142] dark:text-[#D4C2AD]' : ''}>
                        {it.label}
                      </span>
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 ${
                          it.done
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-[#6B5142]/40 dark:text-[#D4C2AD]/40'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7. IMMUTABLE AUDIT TRAIL & FACILITY INSPECTIONS */}
      {mode === 'compliance_audit' && (
        <div className="space-y-4">
          <div>
            <h1 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7] flex items-center gap-2">
              <History className="w-5 h-5 text-[#C66A32] dark:text-[#D6A437]" />
              <span>Compliance Audit Trail &amp; Facility Inspections</span>
            </h1>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
              Exportable, append-only record of every regulatory licence edit, compliance expiry date change, and facility inspection.
            </p>
          </div>
          <ComplianceAuditTrailPanel restaurantId={restaurantId} canManage={canManage} />
        </div>
      )}
    </div>
  );
}
