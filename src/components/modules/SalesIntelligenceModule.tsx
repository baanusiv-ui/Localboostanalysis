import type { WorkspaceData } from '../../lib/api';
import { DailySalesVolumeTrendChart } from '../DailySalesVolumeTrendChart';
import { DemandForecastChart } from '../DemandForecastChart';

export function SalesIntelligenceModule({ workspace, onNavigate }: {
  workspace: WorkspaceData;
  onNavigate: (target: string, subTab?: string) => void;
}) {
  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4 space-y-2">
        <h2 className="text-sm font-semibold">Read-only POS sales intelligence</h2>
        <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
          Historical summaries are reported data, not certified authoritative sales exports. Missing data is not zero sales.
          Billing, inventory, refunds and financial operations remain in the independent POS.
        </p>
        <button type="button" onClick={() => onNavigate('automations', 'active_workflows')}
          className="min-h-[44px] px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium">
          Check POS connection
        </button>
      </section>
      <DailySalesVolumeTrendChart workspace={workspace} onNavigate={onNavigate} />
      <DemandForecastChart workspace={workspace} onNavigateTarget={onNavigate} />
    </div>
  );
}
