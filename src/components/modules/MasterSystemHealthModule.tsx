import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { getGoogleDriveAccessToken } from '../../lib/firebase';

interface HealthReport {
  overallStatus: 'Healthy' | 'Recovering' | 'Degraded' | 'Action Required' | 'Offline';
  checkedAt: string;
  timezone: string;
  deadLetterCount: number;
  queuedJobsCount: number;
  subsystems: Array<{
    id: string;
    label: string;
    status: 'Healthy' | 'Recovering' | 'Degraded' | 'Action Required' | 'Offline';
    connectionState: string;
    latencyMs: number | null;
    lastCheckedAt: string;
    lastSuccessAt: string | null;
    message: string;
    circuit: {
      state: 'closed' | 'open' | 'half_open';
      failureCount: number;
      lastError: string | null;
    };
  }>;
  activeAlerts: Array<{
    id: string;
    severity: 'info' | 'warning' | 'critical';
    service: string;
    message: string;
    recommendedAction: string;
  }>;
}

export function MasterSystemHealthModule({ restaurantId }: { restaurantId: number }) {
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [repairing, setRepairing] = useState(false);
  const [repairSummary, setRepairSummary] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runDiagnostics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const driveToken = getGoogleDriveAccessToken();
      const res = await apiRequest<{ health: HealthReport }>(
        `/api/v1/restaurants/${restaurantId}/master/health`,
        {
          headers: driveToken ? { 'X-Google-Drive-Token': driveToken } : undefined,
        }
      );
      setHealth(res.health);
    } catch (err: any) {
      setError(err?.message || 'Unable to run system health diagnostics.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    void runDiagnostics();
  }, [runDiagnostics]);

  const handleRepairNow = async () => {
    setRepairing(true);
    setError(null);
    try {
      const driveToken = getGoogleDriveAccessToken();
      const res = await apiRequest<{
        repair: { actionsTaken: string[]; healthAfter: HealthReport };
      }>(`/api/v1/restaurants/${restaurantId}/master/health/repair`, {
        method: 'POST',
        headers: driveToken ? { 'X-Google-Drive-Token': driveToken } : undefined,
      });
      setRepairSummary(res.repair.actionsTaken || []);
      setHealth(res.repair.healthAfter);
    } catch (err: any) {
      setError(err?.message || 'Safe repair failed.');
    } finally {
      setRepairing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />
            <span>System Health &amp; Self-Healing Architecture</span>
          </h2>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
            Live monitoring across Firestore, Meta, Google Business Profile, WhatsApp, Gemini AI, publishing queue, and encrypted backups.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void runDiagnostics()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Run Diagnostics</span>
          </button>
          <button
            type="button"
            disabled={repairing}
            onClick={() => void handleRepairNow()}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium cursor-pointer"
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>{repairing ? 'Repairing...' : 'Repair Now'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {repairSummary && repairSummary.length > 0 && (
        <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-4 text-xs space-y-1 text-emerald-900 dark:text-emerald-200">
          <p className="font-semibold">Safe Self-Repair Completed (zero business data altered):</p>
          {repairSummary.map((line, i) => (
            <p key={i}>• {line}</p>
          ))}
        </div>
      )}

      {health && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4">
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">Overall Status</p>
              <p className="mt-1 font-display text-xl font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                {health.overallStatus}
              </p>
              <p className="mt-1 text-[11px] text-[#8E7463] tabular-nums">
                Checked {new Date(health.checkedAt).toLocaleTimeString()} ({health.timezone})
              </p>
            </div>
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4">
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">Scheduled Publishing Queue</p>
              <p className="mt-1 font-display text-xl font-bold text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
                {health.queuedJobsCount}
              </p>
              <p className="mt-1 text-[11px] text-[#8E7463]">Idempotent Asia/Kolkata queue</p>
            </div>
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4">
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">Dead-Letter Jobs</p>
              <p className="mt-1 font-display text-xl font-bold text-[#3B261C] dark:text-[#FFF8E7] tabular-nums">
                {health.deadLetterCount}
              </p>
              <p className="mt-1 text-[11px] text-[#8E7463]">Retryable via Safe Repair Now</p>
            </div>
          </div>

          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] overflow-hidden">
            <div className="px-5 py-3 border-b border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Monitored Subsystems &amp; Circuit Breakers
            </div>
            <div className="divide-y divide-[#E8DEC8] dark:divide-[#3E2B21]">
              {health.subsystems.map((sub) => (
                <div
                  key={sub.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      {sub.status === 'Healthy' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437] shrink-0" />
                      )}
                      <span className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                        {sub.label}
                      </span>
                      <span className="text-[11px] font-mono text-[#6B5142] dark:text-[#D4C2AD]">
                        · {sub.status}
                      </span>
                    </div>
                    <p className="text-[#6B5142] dark:text-[#D4C2AD] pl-6">{sub.message}</p>
                  </div>

                  <div className="pl-6 sm:pl-0 text-[11px] font-mono text-[#8E7463] dark:text-[#B8A590] shrink-0 tabular-nums">
                    Circuit: {sub.circuit.state} ({sub.circuit.failureCount} err)
                    {sub.latencyMs !== null ? ` · ${sub.latencyMs}ms` : ''}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {health.activeAlerts.length > 0 && (
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />
                <span>Actionable Diagnostic Recommendations</span>
              </h3>
              <div className="space-y-2.5 text-xs">
                {health.activeAlerts.map((a) => (
                  <div key={a.id} className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-3">
                    <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                      {a.service}: {a.message}
                    </p>
                    <p className="text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">{a.recommendedAction}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
