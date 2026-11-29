import type { CapitalRegister } from '../../services/pbos-capital-service';
import { formatINR } from '../../domain/pos/utils/formatters';
export const OriginalInvestmentAssets = ({ investments, assets }: Pick<CapitalRegister, 'investments' | 'assets'>) => {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold">Investments, Capital & Fixed Assets Register</h1>
        <p className="text-xs text-[#6B5D57] dark:text-[#B6A9A2]">
          Recorded equity, loans and fixed assets. Depreciation is shown only when posted.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-white dark:bg-[#1D1716] border border-[#E6DDD0] dark:border-[#2E2422] space-y-3">
          <h2 className="text-sm font-semibold">Capital & Loan Register</h2>
          {investments.map((inv) => (
            <div key={inv.id} className="p-3 rounded-lg bg-[#FAF6F0] dark:bg-[#261E1D] flex justify-between text-xs">
              <div>
                <p className="font-semibold">{inv.investorName}</p>
                <p className="text-[#6B5D57]">{inv.type}{['OWNER_CAPITAL','PARTNER_CAPITAL'].includes(inv.type)?inv.ownershipPercent===null?' · Ownership terms not recorded':` · Recorded agreement share ${inv.ownershipPercent}%`:inv.type==='BUSINESS_LOAN'?inv.interestRatePercent===null?' · Interest terms not recorded':` · Nominal agreement interest ${inv.interestRatePercent}%`:''}</p>
                {inv.agreementReference&&<p>Agreement {inv.agreementReference} · Revision {inv.termsRevision}</p>}
              </div>
              <div className="text-right font-mono-tabular">
                <p className="font-semibold">{formatINR(inv.principalPaise)}</p>
                <p className="text-[#3478C9]">Recovered {formatINR(inv.recoveredPaise)}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#1D1716] border border-[#E6DDD0] dark:border-[#2E2422] space-y-3">
          <h2 className="text-sm font-semibold">QR Fixed Asset Register</h2>
          {assets.map((a) => (
            <div key={a.id} className="p-3 rounded-lg bg-[#FAF6F0] dark:bg-[#261E1D] flex justify-between text-xs">
              <div>
                <p className="font-semibold">{a.name}</p>
                <p className="text-[#6B5D57]">
                  {a.qrLabel} · {a.depreciationMethod} ({a.usefulLifeYears}y) · Warranty {a.warrantyUntil}
                </p>
              </div>
              <div className="text-right font-mono-tabular">
                <p className="font-semibold">
                  Book: {formatINR(a.retiredAt ? 0 : a.purchaseCostPaise - a.accumulatedDepreciationPaise)}
                </p>
                <p className="text-[#6B5D57]">{a.retiredAt ? `RETIRED · ${a.retiredAt}` : a.status}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
