import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileText, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../lib/api';

export type ReportPeriodTab = 'daily' | 'weekly' | 'monthly' | 'custom' | 'export';

interface ReportPayload {
  application: string;
  period: string;
  range: { label: string; days: number };
  generatedAt: string;
  restaurant: { id: number; name: string; city: string; address: string };
  recordCounts: Record<string, number>;
  totalRecords: number;
  exportFilename: string;
  credentialsIncluded: boolean;
}

export function MasterReportsModule({
  restaurantId,
  periodTab,
}: {
  restaurantId: number;
  periodTab: ReportPeriodTab;
}) {
  const effectivePeriod = periodTab === 'export' ? 'monthly' : periodTab;
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [report, setReport] = useState<ReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const requestRef = useRef<AbortController | null>(null);
  const scope = JSON.stringify([restaurantId, effectivePeriod, fromDate, toDate]);
  const [reportScope, setReportScope] = useState<string | null>(null);
  const canExport = Boolean(report && reportScope === scope && report.restaurant.id === restaurantId && report.credentialsIncluded === false && !loading && !error);

  const loadReport = useCallback(async () => {
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    setReport(null);
    setReportScope(null);
    if (effectivePeriod === 'custom' && (!fromDate || !toDate || fromDate > toDate)) {
      setLoading(false);
      setError('Select a valid start and end date.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ period: effectivePeriod, format: 'json' });
      if (effectivePeriod === 'custom' && fromDate) params.set('from', fromDate);
      if (effectivePeriod === 'custom' && toDate) params.set('to', toDate);

      const res = await apiRequest<{ report: ReportPayload }>(
        `/api/v1/restaurants/${restaurantId}/master/reports?${params.toString()}`, { signal: request.signal }
      );
      if (request.signal.aborted) return;
      if (res.report.restaurant.id !== restaurantId || res.report.credentialsIncluded !== false) throw new Error('Report identity or credential exclusion could not be verified.');
      setReport(res.report);
      setReportScope(scope);
    } catch (err: any) {
      if (!request.signal.aborted) setError(err?.message || 'Unable to generate report.');
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [restaurantId, effectivePeriod, fromDate, toDate, scope]);

  useEffect(() => {
    void loadReport();
    return () => requestRef.current?.abort();
  }, [loadReport]);

  const handleDownloadJson = () => {
    if (!report || !canExport) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = report.exportFilename.replace(/\.csv$/, '.json');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadCsv = () => {
    if (!report || !canExport) return;
    const rows = [
      ['Collection', 'Reported Record Count', 'Period', 'Generated At'].join(','),
      ...Object.entries(report.recordCounts).map(([col, cnt]) =>
        [col, String(cnt), report.period, report.generatedAt].join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = report.exportFilename.replace(/\.json$/, '.csv');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#3B261C] dark:text-[#FFF8E7] capitalize">
            Paanagam Intelligence — {periodTab === 'export' ? 'Export Center' : `${periodTab} Report`}
          </h2>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
            Sanitized hospitality exports prefixed with <code className="font-mono">paanagam-intelligence-*</code> · Zero credentials or API tokens ever included.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {effectivePeriod === 'custom' && (
            <>
              <input
                type="date"
                aria-label="Report start date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-xs"
              />
              <input
                type="date"
                aria-label="Report end date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] text-xs"
              />
            </>
          )}
          <button
            type="button"
            onClick={() => void loadReport()}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={!canExport}
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium disabled:opacity-60 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            disabled={!canExport}
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-lg border border-[#3B261C] dark:border-[#D6A437] text-[#3B261C] dark:text-[#FFF8E7] text-xs font-medium disabled:opacity-60 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {report && canExport && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E8DEC8] dark:border-[#3E2B21] text-xs">
            <div>
              <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                {report.restaurant.name} · {report.range.label}
              </p>
              <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                Filename: <span className="font-mono">{report.exportFilename}</span> · {report.totalRecords} total reported records
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Credentials Redacted</span>
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 tabular-nums">
            {Object.entries(report.recordCounts).map(([col, count]) => (
              <div
                key={col}
                className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-3 border border-[#E8DEC8]/70 dark:border-[#3E2B21]/70"
              >
                <p className="text-[11px] font-mono text-[#6B5142] dark:text-[#D4C2AD] truncate">
                  {col}
                </p>
                <p className="mt-1 font-display text-lg font-bold text-[#3B261C] dark:text-[#FFF8E7]">
                  {count}
                </p>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 text-[11px] text-[#75604F] dark:text-[#B8A590]">
            <Download className="w-3.5 h-3.5" />
            <span>Generated {new Date(report.generatedAt).toLocaleString()}</span>
          </div>
        </div>
      )}
    </div>
  );
}
